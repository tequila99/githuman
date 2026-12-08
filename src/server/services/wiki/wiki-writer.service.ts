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
  type WikiDraftRow,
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
  WIKI_LINT_MAX_EDITS,
  WIKI_LOG_ROTATE_LINES,
  WIKI_MAX_IMAGES,
  WIKI_PAGE_MAX_BYTES,
  WIKI_RAW_DIR
} from '../../../shared/wiki/constants.ts'
import { noteReferences } from '../../../shared/notes/references.ts'
import { formatWikiPage, parseWikiPage } from '../../../shared/wiki/page.ts'
import { planMerge, WikiMergeError } from '../../../shared/wiki/merge.ts'
import { lintWorkOf, withLintWork } from './wiki-lint-work.ts'
import { indexText, logEntry } from './wiki-content.ts'
import {
  manifestOf,
  projectWikiText,
  type WikiPageProjection
} from './wiki-projection.ts'
import type {
  WikiIngestReceipt,
  WikiLintEdit,
  WikiLintReceipt,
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
          const kind = this.ingest.operation(intent.operationId)?.kind
          if (kind !== 'ingest' && kind !== 'lint') {
            this.ingest.updateOperation(intent.operationId, {
              state: 'interrupted',
              phase: 'interrupted',
              error: 'The server restarted before the commit decision.',
              finishedAt: this.now().toISOString()
            })
          }
        })
        continue
      }
      try {
        if (this.ingest.operation(intent.operationId)?.kind === 'lint') {
          await this.publishLintIntent(intent)
        } else {
          await this.publishIntent(intent)
        }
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
    if (this.ingest.operation(operation.id)?.state !== 'running') {
      throw new WikiConflictError('The operation no longer accepts a commit.')
    }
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
    this.checkProvenance(source.file, current, packagePages, resulting)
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
    const index = indexText(wiki.language, resulting.values())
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
    const log = await this.prepareLog(
      wiki,
      'ingest',
      `${source.file} | ${drafts.length} pages | ${operation.id.slice(0, 8)}`
    )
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
    current: Map<string, WikiPageRow>,
    packagePages: Map<string, WikiPageProjection>,
    resulting: Map<string, WikiPageRow>
  ): void {
    const snapshot = `${WIKI_RAW_DIR}/${sourceFile}`
    // An update may touch an old source page, but this ingest must publish its
    // own snapshot through a new source page.
    const namesSnapshot = [...packagePages.values()].some(projection => {
      const page = projection.row
      return (
        page.valid &&
        page.type === 'source' &&
        page.sources.includes(snapshot) &&
        current.get(page.slug)?.type !== 'source'
      )
    })
    if (!namesSnapshot) {
      throw new WikiInputError(
        `The package has no new source page for ${snapshot}.`
      )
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
      if (page.type === 'source') {
        const before = current.get(page.slug)
        if (before?.type !== 'source') {
          if (page.sources.some(ref => ref !== snapshot)) {
            throw new WikiInputError(
              `The new source page ${page.slug} must name ${snapshot}.`
            )
          }
          continue
        }
        // A source page describes one saved snapshot. Its provenance is
        // immutable, so an update cannot switch to another raw file.
        const unchanged =
          page.sources.length === before.sources.length &&
          page.sources.every(ref => before.sources.includes(ref))
        if (!unchanged) {
          throw new WikiInputError(
            `The source page ${page.slug} must keep its original raw snapshot.`
          )
        }
        continue
      }
      for (const ref of page.sources) {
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
    kind: string,
    subject: string
  ): Promise<{
    entry: WikiIntentFile | null
    archive: WikiIntentFile | null
  }> {
    const dir = this.files.dir(wiki.dirSlug)
    const current = await this.files.read(join(dir, 'log.md'))
    const old = current.ok ? current.text : ''
    const entry = logEntry(this.now().toISOString(), kind, subject)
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

  /**
   * Commits the staged edits and the merge of one lint (ADR 0153). It reuses
   * the intent, the decision and the recovery of an ingest. The package has no
   * source, no new page and no new provenance. Pages that change get a new
   * updated date; the rest of the wiki stays as it is.
   */
  async commitLint(
    operation: WikiOperationRow,
    wiki: WikiRow
  ): Promise<WikiLintReceipt> {
    if (wiki.state === 'recovery_required') {
      throw new WikiRecoveryRequiredError(
        'The wiki has an unresolved publish conflict.'
      )
    }
    const at = this.now().toISOString()
    const drafts = this.ingest.drafts(operation.id, wiki.id)
    if (!drafts.length) {
      // An empty lint is valid. It records completion and changes nothing.
      const receipt: WikiLintReceipt = {
        pagesUpdated: [],
        pagesDeleted: [],
        merged: null,
        rewrittenLinks: 0,
        edits: [],
        logRotated: false,
        manifest: manifestOf(this.repo.pages(wiki.id))
      }
      this.ingest.transaction(() => {
        this.storeLintReceipt(operation.id, 'receipt', receipt)
        this.putLintTarget(operation.id, wiki.id, 'skipped', at)
      })
      return receipt
    }
    const prepared = await this.prepareLint(operation, wiki, drafts, at)
    if (this.ingest.operation(operation.id)?.state !== 'running') {
      throw new WikiConflictError('The operation no longer accepts a commit.')
    }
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
    // The receipt is durable before the decision, so recovery can finish it.
    this.ingest.transaction(() => {
      this.storeLintReceipt(operation.id, 'pending', prepared.receipt)
      this.ingest.insertIntent(intent)
      this.ingest.decide(intent.id, at)
    })
    try {
      return await this.publishLintIntent({ ...intent, decision: true })
    } catch (error) {
      this.blockWiki(wiki.id, error)
      throw new WikiRecoveryRequiredError(
        error instanceof Error
          ? error.message
          : 'The package cannot be published.'
      )
    }
  }

  private async prepareLint(
    operation: WikiOperationRow,
    wiki: WikiRow,
    drafts: WikiDraftRow[],
    at: string
  ): Promise<{ files: WikiIntentFile[]; receipt: WikiLintReceipt }> {
    const dir = this.files.dir(wiki.dirSlug)
    const current = new Map(
      this.repo.pages(wiki.id).map(page => [page.slug, page])
    )
    // Effective body of every valid ordinary page: the file, or its edit draft.
    const bodies = new Map<string, string>()
    const hashes = new Map<string, string | null>()
    for (const page of current.values()) {
      if (page.system || !page.valid) continue
      const read = await this.files.read(join(dir, `${page.slug}.md`))
      hashes.set(page.slug, read.ok ? sha256Hex(read.text) : null)
      if (read.ok) bodies.set(page.slug, parseWikiPage(read.text, true).body)
    }
    for (const draft of drafts) {
      if (draft.isNew) {
        throw new WikiInputError('A lint cannot create a page.')
      }
      const before = current.get(draft.slug)
      if (
        !before ||
        draft.baseHash === null ||
        draft.baseHash !== hashes.get(draft.slug) ||
        draft.baseHash !== before.hash
      ) {
        throw new WikiConflictError(
          `The page ${draft.slug} changed while the package was prepared.`
        )
      }
    }
    const out = new Map<
      string,
      { payload: WikiDraftRow['payload']; edits: WikiLintEdit[] }
    >()
    const deleted: string[] = []
    let merged: WikiLintReceipt['merged'] = null
    let rewrittenLinks = 0
    for (const draft of drafts) {
      const lint = draft.payload.lint
      if (lint?.mergedInto) {
        deleted.push(draft.slug)
      } else if (!lint?.merge) {
        out.set(draft.slug, {
          payload: draft.payload,
          edits: lint?.edits ?? []
        })
        bodies.set(draft.slug, draft.payload.body)
      }
    }
    const mergeDraft = drafts.find(draft => draft.payload.lint?.merge)
    const from = mergeDraft?.payload.lint?.merge?.from
    if (mergeDraft && from) {
      const asPage = (slug: string) => {
        const row = current.get(slug)
        const body = bodies.get(slug)
        if (!row?.type || body === undefined) {
          throw new WikiConflictError(`The page ${slug} is no longer valid.`)
        }
        return {
          slug,
          title: row.title,
          type: row.type,
          tags: row.tags,
          sources: row.sources,
          body
        }
      }
      let plan
      try {
        plan = planMerge({
          target: asPage(mergeDraft.slug),
          from: from.map(asPage),
          others: [...bodies]
            .filter(
              ([slug]) => slug !== mergeDraft.slug && !from.includes(slug)
            )
            .map(([slug, body]) => ({ slug, body }))
        })
      } catch (error) {
        if (error instanceof WikiMergeError) {
          throw new WikiInputError(error.message)
        }
        throw error
      }
      if (plan.merged.body !== mergeDraft.payload.body) {
        throw new WikiConflictError('The merged pages changed. Merge again.')
      }
      out.set(mergeDraft.slug, {
        payload: { ...mergeDraft.payload, ...plan.merged },
        edits: mergeDraft.payload.lint?.edits ?? []
      })
      merged = { from, into: mergeDraft.slug }
      rewrittenLinks = plan.rewrittenLinks
      for (const [slug, body] of plan.rewrites) {
        const row = current.get(slug)
        if (!row?.type) continue
        const existing = out.get(slug)
        out.set(slug, {
          payload: existing
            ? { ...existing.payload, body }
            : {
                title: row.title,
                type: row.type,
                tags: row.tags,
                sources: row.sources,
                body
              },
          edits: [
            ...(existing?.edits ?? []),
            {
              kind: 'link_rewritten',
              slug,
              detail: `Links to merged pages now point to ${mergeDraft.slug}.`
            }
          ]
        })
      }
    }
    const resulting = new Map(current)
    for (const slug of deleted) resulting.delete(slug)
    const intentFiles: WikiIntentFile[] = []
    const projections = new Map<string, WikiPageProjection>()
    for (const [slug, item] of out) {
      const before = current.get(slug)
      if (!before) throw new WikiConflictError(`The page ${slug} disappeared.`)
      const text = formatWikiPage(
        {
          title: item.payload.title,
          type: item.payload.type,
          tags: item.payload.tags,
          created: before.created ?? at,
          updated: at,
          sources: item.payload.sources
        },
        item.payload.body
      )
      const bytes = Buffer.byteLength(text)
      if (bytes > WIKI_PAGE_MAX_BYTES) {
        throw new WikiInputError(`The page ${slug} is larger than 1 MiB.`)
      }
      const projection = projectWikiText(slug, text, bytes)
      if (!projection.row.valid) {
        throw new WikiInputError(
          `The page ${slug} is invalid: ${projection.row.errors.join('; ')}`
        )
      }
      projections.set(slug, projection)
      resulting.set(slug, projection.row)
      intentFiles.push({
        name: `${slug}.md`,
        beforeHash: hashes.get(slug) ?? null,
        afterHash: projection.row.hash,
        text
      })
    }
    for (const slug of deleted) {
      intentFiles.push({
        name: `${slug}.md`,
        beforeHash: hashes.get(slug) ?? null,
        afterHash: null,
        text: ''
      })
    }
    this.checkLintLinks(wiki.id, projections, resulting, deleted)
    const index = indexText(wiki.language, resulting.values())
    const indexHash = await this.fileHash(wiki, 'index.md')
    if (indexHash !== sha256Hex(index)) {
      intentFiles.push({
        name: 'index.md',
        beforeHash: indexHash,
        afterHash: sha256Hex(index),
        text: index
      })
    }
    const log = await this.prepareLog(
      wiki,
      'lint',
      `${out.size} updated | ${deleted.length} removed | ${operation.id.slice(0, 8)}`
    )
    if (log.entry) intentFiles.push(log.entry)
    if (log.archive) intentFiles.push(log.archive)
    const edits = [...out.values()].flatMap(item => item.edits)
    if (edits.length > WIKI_LINT_MAX_EDITS) {
      throw new WikiInputError(
        `The package records ${edits.length} edits, but the limit is ${WIKI_LINT_MAX_EDITS}.`
      )
    }
    const total = intentFiles.reduce(
      (sum, file) => sum + Buffer.byteLength(file.text),
      0
    )
    if (total > WIKI_DRAFT_MAX_BYTES) {
      throw new WikiInputError('The package is larger than 16 MiB.')
    }
    return {
      files: intentFiles,
      receipt: {
        pagesUpdated: [...out.keys()],
        pagesDeleted: deleted,
        merged,
        rewrittenLinks,
        edits,
        logRotated: Boolean(log.archive),
        manifest: ''
      }
    }
  }

  /** Every link of a changed page, and of any page, must keep a valid target. */
  private checkLintLinks(
    wikiId: string,
    projections: Map<string, WikiPageProjection>,
    resulting: Map<string, WikiPageRow>,
    deleted: string[]
  ): void {
    for (const projection of projections.values()) {
      for (const target of projection.targets) {
        if (!resulting.get(target)?.valid) {
          throw new WikiInputError(
            `The page ${projection.row.slug} links to the missing page ${target}.`
          )
        }
      }
    }
    // A page outside the package must not keep a link to a removed page.
    const removed = new Set(deleted)
    for (const link of this.repo.links(wikiId)) {
      const source = resulting.get(link.source)
      if (
        removed.has(link.target) &&
        source?.valid &&
        !source.system &&
        !projections.has(link.source)
      ) {
        throw new WikiConflictError(
          `The page ${link.source} still links to the removed page ${link.target}.`
        )
      }
    }
  }

  private storeLintReceipt(
    operationId: string,
    field: 'pending' | 'receipt',
    receipt: WikiLintReceipt
  ): void {
    const operation = this.ingest.operation(operationId)
    const work = lintWorkOf(operation?.result)
    if (!operation || !work) {
      throw new WikiInputError('The lint operation has no work record.')
    }
    this.ingest.updateOperation(operationId, {
      result: withLintWork(operation.result, { ...work, [field]: receipt })
    })
  }

  private putLintTarget(
    operationId: string,
    wikiId: string,
    state: WikiOperationTargetState,
    at: string
  ): void {
    this.ingest.putTarget({
      operationId,
      wikiId,
      state,
      phase: 'committing',
      sourceId: null,
      receipt: null,
      error: null,
      updatedAt: at
    })
  }

  private async publishLintIntent(
    intent: WikiWriteIntentRow
  ): Promise<WikiLintReceipt> {
    const wiki = this.repo.get(intent.wikiId)
    const operation = this.ingest.operation(intent.operationId)
    if (!wiki || !operation) {
      throw new WikiInputError('The operation or its wiki no longer exists.')
    }
    await this.writeFiles(wiki, intent.files)
    return this.applyLintProjection(wiki, operation, intent)
  }

  private applyLintProjection(
    wiki: WikiRow,
    operation: WikiOperationRow,
    intent: WikiWriteIntentRow
  ): WikiLintReceipt {
    const work = lintWorkOf(operation.result)
    const pending = work?.pending
    if (!work || !pending) {
      throw new WikiInputError('The lint package has no prepared receipt.')
    }
    const at = this.now().toISOString()
    return this.ingest.transaction(() => {
      for (const file of intent.files) {
        if (!file.name.endsWith('.md') || file.name.includes('/')) continue
        const slug = file.name.slice(0, -3)
        if (file.afterHash === null) {
          this.repo.deletePage(wiki.id, slug)
          continue
        }
        const page = projectWikiText(
          slug,
          file.text,
          Buffer.byteLength(file.text)
        )
        this.repo.putPage(wiki.id, page.row, page.targets, page.search)
      }
      const receipt: WikiLintReceipt = {
        ...pending,
        manifest: manifestOf(this.repo.pages(wiki.id))
      }
      this.storeLintReceipt(operation.id, 'receipt', receipt)
      this.putLintTarget(operation.id, wiki.id, 'committed', at)
      this.ingest.finishIntent(intent.id, at)
      this.ingest.clearDrafts(operation.id, wiki.id)
      return receipt
    })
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
      if (file.afterHash === null) {
        await this.files.removeFile(dir, file.name)
        continue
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
