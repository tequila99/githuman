import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { sha256Hex } from '../../utils/hash.ts'
import { WikiFilesRepository } from '../../repositories/wiki-files.repo.ts'
import {
  WikiRepository,
  type WikiPageRow,
  type WikiRow
} from '../../repositories/wiki.repo.ts'
import {
  WikiIngestRepository,
  type WikiIntentFile,
  type WikiOperationRow,
  type WikiWriteIntentRow
} from '../../repositories/wiki-ingest.repo.ts'
import {
  WikiConflictError,
  WikiInputError,
  WikiRecoveryRequiredError
} from '../../errors/wiki.ts'
import {
  WIKI_DRAFT_MAX_BYTES,
  WIKI_LOG_ROTATE_LINES,
  WIKI_MAX_IMAGES,
  WIKI_PAGE_MAX_BYTES,
  WIKI_RAW_DIR
} from '../../../shared/wiki/constants.ts'
import { noteReferences } from '../../../shared/notes/references.ts'
import { formatWikiPage } from '../../../shared/wiki/page.ts'
import { indexText, logEntry } from './wiki-content.ts'
import { projectWikiText, type WikiPageProjection } from './wiki-projection.ts'
import type {
  WikiIngestReceipt,
  WikiOperationTargetState
} from '../../../shared/wiki/types.ts'

// The log rotates by whole records, so an archive keeps the earlier text.
const LOG_ARCHIVE_PREFIX = 'log-'

export interface WikiWriterOptions {
  files: WikiFilesRepository
  repo: WikiRepository
  ingest: WikiIngestRepository
  noteExists?: (storageId: string, noteId: string) => boolean
  now?: () => Date
}

interface PreparedPackage {
  files: WikiIntentFile[]
  pages: WikiPageProjection[]
  receipt: Omit<WikiIngestReceipt, 'backlinks'>
}

/**
 * Validates, records and publishes one page package (ADR 0151).
 * The write intent is durable before the decision. After the decision, a
 * restart finishes exactly that package, or blocks the wiki for repair.
 */
export class WikiWriter {
  private readonly files: WikiFilesRepository
  private readonly repo: WikiRepository
  private readonly ingest: WikiIngestRepository
  private readonly now: () => Date
  constructor(options: WikiWriterOptions) {
    this.files = options.files
    this.repo = options.repo
    this.ingest = options.ingest
    this.now = options.now ?? (() => new Date())
  }

  /** Finishes decided intents and aborts intents without a decision. */
  async recover(): Promise<string[]> {
    const blocked: string[] = []
    for (const intent of this.ingest.pendingIntents()) {
      if (!intent.decision) {
        this.ingest.transaction(() => {
          this.ingest.finishIntent(intent.id, this.now().toISOString())
          // A prepared row is not evidence of a write.
          this.ingest.updateOperation(intent.operationId, {
            state: 'interrupted',
            phase: 'interrupted',
            error: 'The server restarted before the commit decision.',
            finishedAt: this.now().toISOString()
          })
        })
        continue
      }
      try {
        await this.publishIntent(intent)
      } catch (error) {
        blocked.push(intent.wikiId)
        this.blockWiki(intent.wikiId, error)
      }
    }
    return blocked
  }

  private blockWiki(wikiId: string, error: unknown): void {
    this.repo.setState(wikiId, 'recovery_required')
    const message =
      error instanceof Error
        ? error.message
        : 'The package cannot be published.'
    for (const target of this.ingest.targetsForWiki(wikiId)) {
      this.ingest.putTarget({
        ...target,
        state: 'recovery_required',
        phase: 'recovery',
        error: message,
        updatedAt: this.now().toISOString()
      })
    }
  }

  /**
   * Commits the drafts of one operation and wiki. The caller holds the wiki
   * queue, so the manifest cannot change between validation and decision.
   */
  async commit(
    operation: WikiOperationRow,
    wiki: WikiRow
  ): Promise<WikiIngestReceipt> {
    if (wiki.state === 'recovery_required') {
      throw new WikiRecoveryRequiredError(
        'The wiki has an unresolved publish conflict.'
      )
    }
    const source = this.sourceState(operation)
    const duplicate =
      operation.sourceKind === 'query-answer'
        ? operation.sourceOriginId
          ? this.ingest.sourceByQuery(
              wiki.id,
              operation.sourceOriginId,
              source.hash
            )
          : this.ingest.sourceByQuery(wiki.id, operation.id, source.hash)
        : this.ingest.sourceByDedup(
            wiki.id,
            operation.noteRef?.storageId ?? '',
            operation.noteRef?.noteId ?? '',
            source.hash
          )
    const at = this.now().toISOString()
    if (duplicate) {
      const receipt: WikiIngestReceipt = {
        sourceId: duplicate.id,
        sourceFile: duplicate.file,
        pagesCreated: [],
        pagesUpdated: [],
        backlinks: [],
        imagesSkipped: 0,
        logRotated: false
      }
      this.ingest.transaction(() => {
        this.ingest.clearDrafts(operation.id, wiki.id)
        this.putTarget(operation.id, wiki.id, 'skipped', receipt, null, at)
      })
      return receipt
    }
    const prepared = await this.prepare(operation, wiki, source)
    const intent: WikiWriteIntentRow = {
      id: randomUUID(),
      operationId: operation.id,
      wikiId: wiki.id,
      files: prepared.files,
      decision: false,
      state: 'prepared',
      createdAt: at,
      updatedAt: at
    }
    this.ingest.insertIntent(intent)
    // The decision is durable before the first file changes (ADR 0151).
    this.ingest.decide(intent.id, at)
    try {
      return await this.publishIntent({ ...intent, decision: true })
    } catch (error) {
      this.blockWiki(wiki.id, error)
      throw new WikiRecoveryRequiredError(
        error instanceof Error
          ? error.message
          : 'The package cannot be published.'
      )
    }
  }

  private sourceState(operation: WikiOperationRow): {
    id: string
    file: string
    text: string
    hash: string
  } {
    if (
      !operation.sourceId ||
      !operation.sourceFile ||
      operation.sourceText === null ||
      !operation.sourceHash
    ) {
      throw new WikiInputError('The operation has no staged source.')
    }
    return {
      id: operation.sourceId,
      file: operation.sourceFile,
      text: operation.sourceText,
      hash: operation.sourceHash
    }
  }

  private async prepare(
    operation: WikiOperationRow,
    wiki: WikiRow,
    source: { id: string; file: string; text: string; hash: string }
  ): Promise<PreparedPackage> {
    const readUntil = this.ingest.readUntil(operation.id, source.id)
    const sourceBytes = Buffer.byteLength(source.text)
    if (readUntil < sourceBytes) {
      throw new WikiInputError(
        'The staged source is not fully read by the librarian.'
      )
    }
    const drafts = this.ingest.drafts(operation.id, wiki.id)
    if (!drafts.length) {
      throw new WikiInputError('The package has no pages.')
    }
    const at = this.now().toISOString()
    const current = new Map(
      this.repo.pages(wiki.id).map(page => [page.slug, page])
    )
    const packagePages = new Map<string, WikiPageProjection>()
    const intentFiles: WikiIntentFile[] = []
    let created = 0
    for (const draft of drafts) {
      const before = current.get(draft.slug)
      const beforeHash = await this.fileHash(wiki, `${draft.slug}.md`)
      if (draft.isNew) {
        if (beforeHash !== null) {
          throw new WikiConflictError(
            `The page ${draft.slug} appeared while the package was prepared.`
          )
        }
        created++
      } else if (
        !before ||
        draft.baseHash === null ||
        draft.baseHash !== beforeHash
      ) {
        throw new WikiConflictError(
          `The page ${draft.slug} changed while the package was prepared.`
        )
      }
      const text = formatWikiPage(
        {
          title: draft.payload.title,
          type: draft.payload.type,
          tags: draft.payload.tags,
          created: before?.created ?? at,
          updated: at,
          sources: draft.payload.sources
        },
        draft.payload.body
      )
      const bytes = Buffer.byteLength(text)
      if (bytes > WIKI_PAGE_MAX_BYTES) {
        throw new WikiInputError(`The page ${draft.slug} is larger than 1 MiB.`)
      }
      const projection = projectWikiText(draft.slug, text, bytes)
      if (!projection.row.valid) {
        throw new WikiInputError(
          `The page ${draft.slug} is invalid: ${projection.row.errors.join('; ')}`
        )
      }
      packagePages.set(draft.slug, projection)
      intentFiles.push({
        name: `${draft.slug}.md`,
        beforeHash,
        afterHash: projection.row.hash,
        text
      })
    }
    if (created > wiki.newPageLimit) {
      throw new WikiInputError(
        `The package creates ${created} pages, but the wiki allows ${wiki.newPageLimit}.`
      )
    }
    const resulting = new Map(current)
    for (const [slug, projection] of packagePages) {
      resulting.set(slug, projection.row)
    }
    this.checkProvenance(source.file, packagePages, resulting)
    const sourceFile = `${WIKI_RAW_DIR}/${source.file}`
    const rawHash = await this.fileHash(wiki, sourceFile)
    const snapshotHash = sha256Hex(source.text)
    if (rawHash !== null && rawHash !== snapshotHash) {
      throw new WikiConflictError(
        `The snapshot ${source.file} changed while the package was prepared.`
      )
    }
    intentFiles.push({
      name: sourceFile,
      beforeHash: rawHash,
      afterHash: snapshotHash,
      text: source.text
    })
    const index = indexText(
      wiki.language,
      [...resulting.values()]
        .filter(page => page.valid && !page.system && page.type)
        .map(page => ({
          slug: page.slug,
          title: page.title,
          type: page.type!
        }))
    )
    const indexHash = await this.fileHash(wiki, 'index.md')
    if (indexHash !== null && indexHash === sha256Hex(index)) {
      packagePages.set('index', projectWikiText('index', index))
    } else {
      packagePages.set('index', projectWikiText('index', index))
      intentFiles.push({
        name: 'index.md',
        beforeHash: indexHash,
        afterHash: sha256Hex(index),
        text: index
      })
    }
    const log = await this.prepareLog(wiki, operation, source, drafts.length)
    if (log.entry) intentFiles.push(log.entry)
    if (log.archive) intentFiles.push(log.archive)
    const total = intentFiles.reduce(
      (sum, file) => sum + Buffer.byteLength(file.text),
      0
    )
    if (total > WIKI_DRAFT_MAX_BYTES) {
      throw new WikiInputError('The package is larger than 16 MiB.')
    }
    return {
      files: intentFiles,
      pages: [...packagePages.values()],
      receipt: {
        sourceId: source.id,
        sourceFile: source.file,
        pagesCreated: drafts
          .filter(draft => draft.isNew)
          .map(draft => draft.slug),
        pagesUpdated: drafts
          .filter(draft => !draft.isNew)
          .map(draft => draft.slug),
        imagesSkipped: 0,
        logRotated: Boolean(log.archive)
      }
    }
  }

  private checkProvenance(
    sourceFile: string,
    packagePages: Map<string, WikiPageProjection>,
    resulting: Map<string, WikiPageRow>
  ): void {
    const hasSourcePage = [...resulting.values()].some(
      page => page.valid && page.type === 'source'
    )
    if (!hasSourcePage) {
      throw new WikiInputError('The package has no valid source page.')
    }
    for (const projection of packagePages.values()) {
      if (projection.row.system) continue
      const page = projection.row
      for (const target of projection.targets) {
        const linked = resulting.get(target)
        if (!linked?.valid) {
          throw new WikiInputError(
            `The page ${page.slug} links to the missing page ${target}.`
          )
        }
      }
      if (!page.sources.length) {
        throw new WikiInputError(`The page ${page.slug} has no provenance.`)
      }
      for (const ref of page.sources) {
        if (page.type === 'source') {
          if (ref !== `${WIKI_RAW_DIR}/${sourceFile}`) {
            throw new WikiInputError(
              `The source page ${page.slug} must name raw/${sourceFile}.`
            )
          }
          continue
        }
        const origin = resulting.get(ref)
        if (!origin?.valid || origin.type !== 'source') {
          throw new WikiInputError(
            `The page ${page.slug} must cite a source page of this wiki.`
          )
        }
      }
    }
  }

  private async prepareLog(
    wiki: WikiRow,
    operation: WikiOperationRow,
    source: { file: string },
    pageCount: number
  ): Promise<{
    entry: WikiIntentFile | null
    archive: WikiIntentFile | null
  }> {
    const dir = this.files.dir(wiki.dirSlug)
    const current = await this.files.read(join(dir, 'log.md'))
    const old = current.ok ? current.text : ''
    const entry = logEntry(
      this.now().toISOString(),
      'ingest',
      `${source.file} | ${pageCount} pages | ${operation.id.slice(0, 8)}`
    )
    if (
      lineCount(old) + lineCount(entry) > WIKI_LOG_ROTATE_LINES &&
      old.trim()
    ) {
      const archiveName = await this.archiveName(wiki, old)
      const header = old.split('\n')[0] ?? '# Log'
      const text = header.endsWith('\n') ? header : header + '\n'
      const next = `${text}\n${entry}`
      return {
        entry: {
          name: 'log.md',
          beforeHash: sha256Hex(old),
          afterHash: sha256Hex(next),
          text: next
        },
        archive: {
          name: archiveName,
          beforeHash: null,
          afterHash: sha256Hex(old),
          text: old
        }
      }
    }
    const separator = old && !old.endsWith('\n') ? '\n\n' : old ? '\n' : ''
    const text = old + separator + entry
    return {
      entry: {
        name: 'log.md',
        beforeHash: current.ok ? sha256Hex(old) : null,
        afterHash: sha256Hex(text),
        text
      },
      archive: null
    }
  }

  private async archiveName(wiki: WikiRow, old: string): Promise<string> {
    const date = this.now().toISOString().slice(0, 10)
    const dir = this.files.dir(wiki.dirSlug)
    for (let index = 0; ; index++) {
      const name = `${LOG_ARCHIVE_PREFIX}${date}${index ? `-${index + 1}` : ''}.md`
      const read = await this.files.read(join(dir, name))
      if (!read.ok) return name
      if (read.text === old) return name
    }
  }

  private async fileHash(wiki: WikiRow, name: string): Promise<string | null> {
    const read = await this.files.read(join(this.files.dir(wiki.dirSlug), name))
    return read.ok ? sha256Hex(read.text) : null
  }

  private async publishIntent(
    intent: WikiWriteIntentRow
  ): Promise<WikiIngestReceipt> {
    const wiki = this.repo.get(intent.wikiId)
    const operation = this.ingest.operation(intent.operationId)
    if (!wiki || !operation) {
      throw new WikiInputError('The operation or its wiki no longer exists.')
    }
    await this.writeFiles(wiki, intent.files)
    return this.applyProjection(wiki, operation, intent)
  }

  private async writeFiles(
    wiki: WikiRow,
    files: WikiIntentFile[]
  ): Promise<void> {
    const dir = this.files.dir(wiki.dirSlug)
    for (const file of files) {
      const path = join(dir, file.name)
      const read = await this.files.read(path)
      const current = read.ok ? sha256Hex(read.text) : null
      if (current === file.afterHash) continue
      if (
        (file.beforeHash === null && current !== null) ||
        (file.beforeHash !== null && current !== file.beforeHash)
      ) {
        throw new WikiConflictError(
          `The file ${file.name} changed outside GitHuman.`
        )
      }
      const parent = file.name.includes('/')
        ? join(dir, file.name.split('/')[0] ?? '')
        : dir
      await this.files.writeAtomic(
        parent,
        file.name.split('/').at(-1) ?? file.name,
        file.text
      )
    }
    await this.files.syncDirectory(dir)
  }

  private applyProjection(
    wiki: WikiRow,
    operation: WikiOperationRow,
    intent: WikiWriteIntentRow
  ): WikiIngestReceipt {
    const pages = intent.files
      .filter(file => file.name.endsWith('.md') && !file.name.includes('/'))
      .map(file =>
        projectWikiText(
          file.name.slice(0, -3),
          file.text,
          Buffer.byteLength(file.text)
        )
      )
    const drafts = this.ingest.drafts(operation.id, wiki.id)
    const source = this.sourceState(operation)
    const imageRefs = noteReferences(source.text)
      .filter(ref => ref.image)
      .map(ref => ref.href)
    const images = imageRefs.slice(0, WIKI_MAX_IMAGES)
    const at = this.now().toISOString()
    const pageSlugs = pages
      .filter(page => page.row.valid && !page.row.system)
      .map(page => page.row.slug)
    return this.ingest.transaction(() => {
      for (const page of pages) {
        this.repo.putPage(wiki.id, page.row, page.targets, page.search)
      }
      this.ingest.putSource({
        id: source.id,
        wikiId: wiki.id,
        file: source.file,
        kind: operation.sourceKind,
        noteStorageId: operation.noteRef?.storageId ?? null,
        noteId: operation.noteRef?.noteId ?? null,
        notePath: operation.sourceNotePath,
        queryOperationId:
          operation.sourceKind === 'query-answer'
            ? (operation.sourceOriginId ?? operation.id)
            : null,
        answerHash:
          operation.sourceKind === 'query-answer' ? source.hash : null,
        contentHash: source.hash,
        images: images.map(href => ({ href, hash: null })),
        createdAt: at
      })
      const backlinks = [
        ...new Map(
          pageSlugs
            .flatMap(slug => this.repo.backlinks(wiki.id, slug))
            .map(link => [link.slug, link])
        ).values()
      ]
      const receipt: WikiIngestReceipt = {
        sourceId: source.id,
        sourceFile: source.file,
        pagesCreated: drafts
          .filter(draft => draft.isNew)
          .map(draft => draft.slug),
        pagesUpdated: drafts
          .filter(draft => !draft.isNew)
          .map(draft => draft.slug),
        backlinks,
        imagesSkipped: imageRefs.length - images.length,
        logRotated: intent.files.some(file =>
          file.name.startsWith(LOG_ARCHIVE_PREFIX)
        )
      }
      this.putTarget(operation.id, wiki.id, 'committed', receipt, null, at)
      this.ingest.finishIntent(intent.id, at)
      this.ingest.clearDrafts(operation.id, wiki.id)
      return receipt
    })
  }

  private putTarget(
    operationId: string,
    wikiId: string,
    state: WikiOperationTargetState,
    receipt: WikiIngestReceipt,
    error: string | null,
    at: string
  ): void {
    this.ingest.putTarget({
      operationId,
      wikiId,
      state,
      phase: 'committing',
      sourceId: receipt.sourceId,
      receipt,
      error,
      updatedAt: at
    })
  }
}

function lineCount(text: string): number {
  return text ? text.split('\n').length : 0
}
