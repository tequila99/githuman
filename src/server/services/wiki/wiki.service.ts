import PQueue from 'p-queue'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { EventBus } from '../../event-bus.ts'
import { sha256Hex } from '../../utils/hash.ts'
import { RootLock } from '../../utils/root-lock.ts'
import { decodeCursor, encodeCursor } from '../../utils/cursor.ts'
import { canonicalJson } from '../../../shared/utils/canonical-json.ts'
import { isRecord } from '../../../shared/utils/guards.ts'
import {
  WikiRepository,
  type WikiPageRow,
  type WikiRow
} from '../../repositories/wiki.repo.ts'
import { WikiFilesRepository } from '../../repositories/wiki-files.repo.ts'
import {
  WikiIngestRepository,
  type WikiOperationRow
} from '../../repositories/wiki-ingest.repo.ts'
import {
  WikiConflictError,
  WikiInputError,
  WikiNotFoundError,
  WikiOperationNotFoundError,
  WikiPageNotFoundError,
  WikiRootLockedError,
  WikiSearchUnavailableError
} from '../../errors/wiki.ts'
import {
  WIKI_DEFAULT_NEW_PAGE_LIMIT,
  WIKI_DESCRIPTION_MAX,
  WIKI_INSTRUCTIONS_MAX,
  WIKI_LIST_LIMIT_MAX,
  WIKI_METADATA_FILE,
  WIKI_NAME_MAX,
  WIKI_RAW_DIR,
  WIKI_SEARCH_QUERY_MAX,
  WIKI_SMALL_PAGE_CODEPOINTS,
  WIKI_SNAPSHOT_FILE_PATTERN
} from '../../../shared/wiki/constants.ts'
import { isSystemSlug, uniqueSlug } from '../../../shared/wiki/slug.ts'
import { nameKey } from '../../../shared/utils/name.ts'
import { parseWikiLinks } from '../../../shared/wiki/links.ts'
import { parseWikiPage, repairWikiTitle } from '../../../shared/wiki/page.ts'
import { splitNote, noteProperties } from '../../../shared/notes/document.ts'
import {
  normalizeSearch,
  searchMatchExpression,
  searchTokens
} from '../../../shared/artifacts/search.ts'
import { codepoints } from '../../../shared/utils/strings.ts'
import type {
  CreateWikiInput,
  UpdateWikiInput,
  Wiki,
  WikiCheck,
  WikiLintFinding,
  WikiLintReceipt,
  WikiFinding,
  WikiList,
  WikiPage,
  WikiGraph,
  WikiPageType,
  WikiPages,
  WikiSearchResult,
  WikiSnapshot
} from '../../../shared/wiki/types.ts'
import {
  indexText,
  initialLog,
  logEntry,
  metadataText,
  obsidianAppText
} from './wiki-content.ts'
import { manifestOf, projectWikiText } from './wiki-projection.ts'
import { WikiWriter } from './wiki-writer.service.ts'
import {
  WikiSourcesService,
  type FrozenNote,
  type StagedSource
} from './wiki-sources.service.ts'
import type { WikiIngestReceipt } from '../../../shared/wiki/types.ts'

// Only these ordinary page types belong to the wiki graph.
const GRAPH_PAGE_TYPES = [
  'entity',
  'concept'
] as const satisfies readonly WikiPageType[]

// The lock file lives in the wiki root, next to the wiki directories.
const ROOT_LOCK_FILE = '.githuman-wiki-root.lock'
// Default page of lists and search.
const DEFAULT_LIMIT = 50
// Plain-text excerpt length of a search hit.
const SNIPPET_CHARS = 240
// Who asked for a change. An agent cannot set instructions or the page limit.
export type WikiActorKind = 'user' | 'agent'

export interface WikiServiceOptions {
  db: DatabaseSync
  root: string
  eventBus: EventBus
  /** True when the note still exists. The snapshot view uses it. */
  noteExists?: (storageId: string, noteId: string) => boolean
  now?: () => Date
}

interface Cursor {
  offset: number
  epoch: number
  digest: string
}

/** Reads the offset of a list cursor that belongs to one request and epoch. */
function readOffsetCursor(
  value: string | undefined,
  digest: string,
  epoch: number
): number {
  if (!value) return 0
  const cursor = decodeCursor(value)
  if (
    !cursor ||
    cursor.digest !== digest ||
    !Number.isSafeInteger(cursor.offset) ||
    Number(cursor.offset) < 0
  ) {
    throw new WikiInputError('The cursor does not match the request.')
  }
  if (cursor.epoch !== epoch) {
    throw new WikiConflictError('The list changed. Restart pagination.')
  }
  return Number(cursor.offset)
}

/** Builds the cursor of the next offset of one list request. */
function nextOffsetCursor(
  offset: number,
  epoch: number,
  digest: string
): string {
  const cursor: Cursor = { offset, epoch, digest }
  return encodeCursor(cursor)
}

function finding(
  code: WikiFinding['code'],
  slug: string | null,
  target: string | null,
  message: string,
  severity: WikiFinding['severity'] = 'error'
): WikiFinding {
  return { code, severity, slug, target, message }
}

/**
 * Wiki catalog, file projection, reads, search and the structure check (ADR 0150).
 * Files hold page content; the database holds metadata and rebuildable projections.
 * Every server write to one wiki goes through the queue of that wiki.
 */
export class WikiService {
  readonly root: string
  private readonly repo: WikiRepository
  private readonly files: WikiFilesRepository
  private readonly ingest: WikiIngestRepository
  private readonly writer: WikiWriter
  private readonly sources: WikiSourcesService
  private readonly bus: EventBus
  private readonly lock: RootLock
  private readonly noteExists: (storageId: string, noteId: string) => boolean
  private readonly now: () => Date
  private readonly queues = new Map<string, PQueue>()
  // Hold a wiki for an entire analysis, including the librarian turn.
  private readonly operationQueues = new Map<string, PQueue>()
  private readonly deleteObservers = new Set<(id: string) => void>()
  // Create and recovery change the root directory; they run one at a time.
  private readonly catalogQueue = new PQueue({ concurrency: 1 })
  private ready: Promise<void> | undefined
  private closed = false
  constructor(options: WikiServiceOptions) {
    this.root = options.root
    this.repo = new WikiRepository(options.db)
    this.files = new WikiFilesRepository(options.root)
    this.ingest = new WikiIngestRepository(options.db)
    this.writer = new WikiWriter({
      files: this.files,
      repo: this.repo,
      ingest: this.ingest,
      now: options.now
    })
    this.sources = new WikiSourcesService(this.files, this.ingest)
    this.bus = options.eventBus
    this.lock = new RootLock(options.root, ROOT_LOCK_FILE)
    this.noteExists = options.noteExists ?? (() => false)
    this.now = options.now ?? (() => new Date())
  }

  // Lifecycle

  /**
   * Takes the root lock, finishes interrupted create and delete, and scans every wiki.
   * Without the root directory nothing happens until the first create.
   */
  async start(create = false): Promise<void> {
    if (this.lock.isHeld && this.ready) return this.ready
    if (!create && !(await this.files.isDirectory(this.root))) {
      if (!this.repo.all().length) return
    }
    this.ready ??= this.acquire()
    try {
      await this.ready
    } catch (error) {
      // A later call can try again after the other owner stops.
      this.ready = undefined
      throw error
    }
  }
  private async acquire(): Promise<void> {
    const result = await this.lock.acquire()
    if (!result.ok) throw new WikiRootLockedError(result.reason)
    // A durable publish finishes before any read view is rebuilt (ADR 0151).
    await this.writer.recover()
    await this.recover()
    for (const wiki of this.repo.all()) {
      if (wiki.state === 'active') await this.reconcile(wiki.id)
    }
  }
  async close(): Promise<void> {
    this.closed = true
    await this.catalogQueue.onIdle()
    await Promise.all([...this.queues.values()].map(queue => queue.onIdle()))
    await this.lock.release()
  }
  private queue(wikiId: string): PQueue {
    let queue = this.queues.get(wikiId)
    if (!queue) {
      queue = new PQueue({ concurrency: 1 })
      this.queues.set(wikiId, queue)
    }
    return queue
  }
  /** Serializes checks and librarian targets without consuming an agent slot. */
  scheduleOperation<T>(wikiId: string, run: () => Promise<T>): Promise<T> {
    let queue = this.operationQueues.get(wikiId)
    if (!queue) {
      queue = new PQueue({ concurrency: 1 })
      this.operationQueues.set(wikiId, queue)
    }
    return queue.add(run)
  }

  /** Runs one server write of a wiki after the earlier ones. */
  private serialize<T>(wikiId: string, run: () => Promise<T>): Promise<T> {
    if (this.closed) {
      throw new WikiRootLockedError('The wiki service is closed.')
    }
    return this.queue(wikiId).add(run)
  }
  private changed(wikiId?: string): void {
    this.bus.publish(
      wikiId ? { type: 'wiki:changed', wikiId } : { type: 'wiki:changed' }
    )
  }
  private async recover(): Promise<void> {
    await this.catalogQueue.add(async () => {
      const rows = this.repo.all()
      for (const wiki of rows) {
        if (wiki.state === 'provisioning') {
          await this.files.initialize(
            wiki.id,
            wiki.dirSlug,
            this.initialFiles(wiki)
          )
          this.repo.setState(wiki.id, 'active')
        } else if (wiki.state === 'deleting') {
          await this.files.removeWiki(wiki.id, wiki.dirSlug)
          this.repo.remove(wiki.id)
        }
      }
      const known = new Set(rows.map(wiki => wiki.id))
      for (const name of await this.files.rootEntries()) {
        const match = /^\.(?:staging|deleting)-([0-9a-f-]{36})$/.exec(name)
        if (match && !known.has(match[1] ?? '')) {
          await this.files.removeTree(join(this.root, name))
        }
      }
      for (const wiki of this.repo.all()) {
        if (wiki.state === 'active') await this.exportMetadata(wiki)
      }
    })
  }
  /** The catalog is the truth; the export file follows it after a crash. */
  private async exportMetadata(wiki: WikiRow): Promise<void> {
    const dir = this.files.dir(wiki.dirSlug)
    if (!(await this.files.isDirectory(dir))) return
    const text = metadataText(wiki)
    const current = await this.files.read(join(dir, WIKI_METADATA_FILE))
    if (!current.ok || current.text !== text) {
      await this.files.writeAtomic(dir, WIKI_METADATA_FILE, text)
    }
  }
  private initialFiles(wiki: WikiRow): Record<string, string> {
    return {
      'index.md': indexText(wiki.language, []),
      'log.md': initialLog(wiki),
      '.obsidian/app.json': obsidianAppText(),
      [WIKI_METADATA_FILE]: metadataText(wiki)
    }
  }

  // Catalog

  private active(id: string): WikiRow {
    const wiki = this.repo.get(id)
    if (!wiki || wiki.state !== 'active') {
      throw new WikiNotFoundError('Wiki not found.')
    }
    return wiki
  }
  private toWiki(row: WikiRow): Wiki {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      language: row.language,
      instructions: row.instructions,
      newPageLimit: row.newPageLimit,
      dirSlug: row.dirSlug,
      revision: row.revision,
      pageCount: this.repo.pageCount(row.id),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt
    }
  }
  /** Called after a wiki directory is gone, so operations can cancel. */
  onDeleted(observer: (id: string) => void): () => void {
    this.deleteObservers.add(observer)
    return () => this.deleteObservers.delete(observer)
  }

  async list(): Promise<WikiList> {
    await this.start()
    return {
      root: this.root,
      wikis: this.repo
        .all()
        .filter(wiki => wiki.state === 'active')
        .map(wiki => this.toWiki(wiki))
    }
  }
  async get(id: string): Promise<Wiki> {
    await this.start()
    return this.toWiki(this.active(id))
  }
  private checkText(name: string, description: string, instructions: string) {
    if (!name.trim() || codepoints(name) > WIKI_NAME_MAX) {
      throw new WikiInputError(
        `The name must have 1 to ${WIKI_NAME_MAX} characters.`
      )
    }
    if (codepoints(description) > WIKI_DESCRIPTION_MAX) {
      throw new WikiInputError(
        `The description is longer than ${WIKI_DESCRIPTION_MAX} characters.`
      )
    }
    if (codepoints(instructions) > WIKI_INSTRUCTIONS_MAX) {
      throw new WikiInputError(
        `The instructions are longer than ${WIKI_INSTRUCTIONS_MAX} characters.`
      )
    }
  }
  /**
   * Idempotent by requestId. The row is provisioning until the directory is complete,
   * so no reader sees a half-made wiki. Recovery finishes it after a crash.
   */
  async create(input: CreateWikiInput, actor: WikiActorKind): Promise<Wiki> {
    await this.start(true)
    const name = input.name.trim()
    const description = (input.description ?? '').trim()
    const instructions = actor === 'user' ? (input.instructions ?? '') : ''
    const newPageLimit =
      actor === 'user'
        ? (input.newPageLimit ?? WIKI_DEFAULT_NEW_PAGE_LIMIT)
        : WIKI_DEFAULT_NEW_PAGE_LIMIT
    this.checkText(name, description, instructions)
    const digest = sha256Hex(
      canonicalJson({
        name,
        description,
        language: input.language,
        instructions,
        newPageLimit
      })
    )
    const wiki = await this.catalogQueue.add(async () => {
      const existing = this.repo.byRequest(input.requestId)
      let row: WikiRow
      if (existing) {
        if (existing.requestDigest !== digest) {
          throw new WikiConflictError(
            'This requestId was used with other parameters.'
          )
        }
        if (existing.state === 'deleting') {
          throw new WikiConflictError(
            'The wiki of this request is being deleted.'
          )
        }
        row = existing
      } else {
        const key = nameKey(name)
        const taken = new Set([
          ...this.repo.dirSlugs(),
          ...(await this.files.rootEntries()).map(entry => entry.toLowerCase())
        ])
        const at = this.now().toISOString()
        row = {
          id: randomUUID(),
          requestId: input.requestId,
          requestDigest: digest,
          dirSlug: uniqueSlug(name, taken),
          name,
          description,
          language: input.language,
          instructions,
          newPageLimit,
          revision: 1,
          state: 'provisioning',
          createdAt: at,
          updatedAt: at
        }
        this.repo.transaction(() => {
          if (this.repo.nameTaken(key, null)) {
            throw new WikiConflictError('A wiki with this name already exists.')
          }
          this.repo.insert(row, key)
        })
      }
      if (row.state === 'provisioning') {
        await this.files.initialize(row.id, row.dirSlug, this.initialFiles(row))
        this.repo.setState(row.id, 'active')
        row = { ...row, state: 'active' }
      }
      return row
    })
    await this.reconcile(wiki.id)
    this.changed()
    return this.toWiki(this.active(wiki.id))
  }
  /** Name and description for anybody; instructions and the limit only for the user. */
  async update(
    id: string,
    input: UpdateWikiInput,
    actor: WikiActorKind
  ): Promise<Wiki> {
    await this.start()
    if (
      actor === 'agent' &&
      (input.instructions !== undefined || input.newPageLimit !== undefined)
    ) {
      throw new WikiInputError(
        'An agent can change only the name and description.'
      )
    }
    const row = await this.serialize(id, async () => {
      const current = this.active(id)
      if (current.revision !== input.expectedRevision) {
        throw new WikiConflictError(
          'The wiki changed. Reload it and try again.'
        )
      }
      const name = input.name?.trim() ?? current.name
      const description = input.description?.trim() ?? current.description
      const instructions = input.instructions ?? current.instructions
      const newPageLimit = input.newPageLimit ?? current.newPageLimit
      this.checkText(name, description, instructions)
      const key = nameKey(name)
      const updatedAt = this.now().toISOString()
      this.repo.transaction(() => {
        if (this.repo.nameTaken(key, id)) {
          throw new WikiConflictError('A wiki with this name already exists.')
        }
        if (
          !this.repo.updateMetadata(
            id,
            input.expectedRevision,
            { name, description, instructions, newPageLimit, updatedAt },
            key
          )
        ) {
          throw new WikiConflictError(
            'The wiki changed. Reload it and try again.'
          )
        }
      })
      const next = this.active(id)
      await this.exportMetadata(next)
      return next
    })
    this.changed(id)
    return this.toWiki(row)
  }
  /** The current name and revision protect against deleting a renamed wiki. */
  async delete(
    id: string,
    confirmName: string,
    expectedRevision: number
  ): Promise<void> {
    await this.start()
    await this.serialize(id, async () => {
      const wiki = this.active(id)
      if (wiki.revision !== expectedRevision) {
        throw new WikiConflictError(
          'The wiki changed. Reload it and try again.'
        )
      }
      if (wiki.name !== confirmName) {
        throw new WikiInputError(
          'The confirmation does not match the wiki name.'
        )
      }
      this.repo.setState(id, 'deleting')
      await this.catalogQueue.add(async () => {
        await this.files.removeWiki(wiki.id, wiki.dirSlug)
        this.repo.remove(wiki.id)
      })
    })
    this.queues.delete(id)
    for (const observer of this.deleteObservers) observer(id)
    this.changed()
  }

  // Ingest

  /** Freezes one saved note for an operation. The raw file appears on commit. */
  async freezeSource(wikiId: string, note: FrozenNote): Promise<StagedSource> {
    await this.start()
    return this.sources.stage(this.active(wikiId), note, this.now())
  }
  /** A staged source before the librarian knows the targets. */
  async freezeRoutingSource(note: FrozenNote): Promise<StagedSource> {
    await this.start()
    return this.sources.stage(null, note, this.now())
  }
  /** Hash of the current page file, or null when the page does not exist. */
  async pageHash(wikiId: string, slug: string): Promise<string | null> {
    await this.start()
    const wiki = this.active(wikiId)
    const row = this.repo.page(wikiId, slug)
    if (row) return row.hash
    const read = await this.files.read(
      join(this.files.dir(wiki.dirSlug), `${slug}.md`)
    )
    return read.ok ? sha256Hex(read.text) : null
  }
  /** One chunk of the staged source. Coverage grows only on contiguous reads. */
  async sourceChunk(
    operationId: string,
    offset: number,
    length?: number
  ): Promise<{
    text: string
    offset: number
    nextOffset: number
    total: number
  }> {
    const operation = this.ingest.operation(operationId)
    if (!operation) {
      throw new WikiOperationNotFoundError('Operation not found.')
    }
    const source = this.operationSource(operation)
    return this.sources.read(operationId, source, offset, length)
  }
  private operationSource(operation: WikiOperationRow): StagedSource {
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
      hash: operation.sourceHash,
      text: operation.sourceText,
      bytes: Buffer.byteLength(operation.sourceText),
      images: [],
      imagesSkipped: 0
    }
  }
  /**
   * Publishes the drafts of one operation and wiki. The wiki queue also keeps
   * the manifest stable between validation and the durable decision.
   */
  async publish(
    operationId: string,
    wikiId: string
  ): Promise<WikiIngestReceipt> {
    await this.start()
    const operation = this.ingest.operation(operationId)
    if (!operation) {
      throw new WikiOperationNotFoundError('Operation not found.')
    }
    const wiki = this.repo.get(wikiId)
    if (!wiki) throw new WikiNotFoundError('Wiki not found.')
    if (wiki.state === 'recovery_required') {
      throw new WikiConflictError(
        'The wiki has an unresolved publish conflict.'
      )
    }
    if (wiki.state !== 'active') throw new WikiNotFoundError('Wiki not found.')
    const receipt = await this.serialize(wikiId, () =>
      this.writer.commit(operation, wiki)
    )
    this.changed(wikiId)
    return receipt
  }

  /** Publishes the staged package of a lint under the queue of the wiki. */
  async publishLint(
    operationId: string,
    wikiId: string
  ): Promise<WikiLintReceipt> {
    await this.start()
    const operation = this.ingest.operation(operationId)
    if (!operation) {
      throw new WikiOperationNotFoundError('Operation not found.')
    }
    const wiki = this.repo.get(wikiId)
    if (!wiki) throw new WikiNotFoundError('Wiki not found.')
    if (wiki.state === 'recovery_required') {
      throw new WikiConflictError(
        'The wiki has an unresolved publish conflict.'
      )
    }
    if (wiki.state !== 'active') throw new WikiNotFoundError('Wiki not found.')
    const receipt = await this.serialize(wikiId, () =>
      this.writer.commitLint(operation, wiki)
    )
    this.changed(wikiId)
    return receipt
  }

  // Projection

  /** Cheap file signature of one wiki. The watcher compares it between polls. */
  async signature(id: string): Promise<string> {
    const wiki = this.repo.get(id)
    if (!wiki || wiki.state !== 'active') return ''
    const dir = this.files.dir(wiki.dirSlug)
    const [entries, raw] = await Promise.all([
      this.files.list(dir).catch(() => []),
      this.files.list(join(dir, WIKI_RAW_DIR)).catch(() => [])
    ])
    return JSON.stringify(
      [entries, raw].map(list =>
        list.map(e => [e.name, e.kind, e.size, e.mtimeMs])
      )
    )
  }
  /** Active wiki IDs; the watcher polls them. */
  activeIds(): string[] {
    return this.repo
      .all()
      .filter(wiki => wiki.state === 'active')
      .map(wiki => wiki.id)
  }
  /**
   * Rescans one wiki and updates its projection. Unchanged files keep their rows.
   * Returns true when the projection changed.
   */
  async reconcile(id: string): Promise<boolean> {
    return this.serialize(id, () => this.scan(id))
  }
  private async scan(id: string): Promise<boolean> {
    const wiki = this.repo.get(id)
    if (!wiki || wiki.state !== 'active') return false
    const dir = this.files.dir(wiki.dirSlug)
    const entries = await this.files.list(dir)
    const known = new Map(this.repo.pages(id).map(page => [page.slug, page]))
    const seen = new Set<string>()
    let changed = false
    for (const entry of entries) {
      if (entry.name.startsWith('.') || !entry.name.endsWith('.md')) continue
      if (entry.kind === 'directory' || entry.kind === 'other') continue
      const slug = entry.name.slice(0, -3)
      seen.add(slug)
      const page = await this.project(
        dir,
        entry.name,
        slug,
        entry.kind === 'symlink'
      )
      const old = known.get(slug)
      if (old && old.hash === page.row.hash && old.valid === page.row.valid) {
        continue
      }
      this.repo.putPage(id, page.row, page.targets, page.search)
      changed = true
    }
    const removed = [...known.keys()].filter(slug => !seen.has(slug))
    if (removed.length) {
      this.repo.transaction(() => {
        for (const slug of removed) this.repo.deletePage(id, slug)
      })
      changed = true
    }
    return changed
  }
  private async project(
    dir: string,
    file: string,
    slug: string,
    symlink: boolean
  ) {
    const system = isSystemSlug(slug)
    const invalid = (errors: string[], hash: string, body = '') => ({
      row: {
        slug,
        system,
        valid: false,
        title: slug,
        type: null,
        tags: [],
        sources: [],
        created: null,
        updated: null,
        errors,
        hash,
        bytes: 0,
        bodyChars: codepoints(body)
      } satisfies WikiPageRow,
      targets: parseWikiLinks(body).map(link => link.target),
      search: null
    })
    if (symlink) {
      return invalid(
        ['The file is a symbolic link. GitHuman does not follow it.'],
        'symlink'
      )
    }
    const read = await this.files.read(join(dir, file))
    if (!read.ok) {
      return invalid(
        [
          read.reason === 'too-large'
            ? 'The file is larger than 1 MiB.'
            : `The file cannot be read (${read.reason}).`
        ],
        read.reason
      )
    }
    return projectWikiText(slug, read.text, read.bytes)
  }

  // Reads

  async graph(id: string): Promise<WikiGraph> {
    await this.start()
    this.active(id)
    const pages = this.repo.pages(id)
    const links = this.repo.links(id)
    const nodes: WikiGraph['nodes'] = []
    for (const page of pages) {
      if (!page.valid) continue
      if (page.system && page.slug === 'index') {
        nodes.push({ slug: page.slug, title: page.title, kind: 'index' })
      } else if (!page.system) {
        const kind = GRAPH_PAGE_TYPES.find(type => type === page.type)
        if (kind) nodes.push({ slug: page.slug, title: page.title, kind })
      }
    }
    nodes.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    const indices = new Map(nodes.map((node, index) => [node.slug, index]))
    const unique = new Set<string>()
    const pairs: WikiGraph['links'] = []
    for (const link of links) {
      const source = indices.get(link.source)
      const target = indices.get(link.target)
      if (source === undefined || target === undefined || source === target) {
        continue
      }
      const key = `${source}:${target}`
      if (unique.has(key)) continue
      unique.add(key)
      pairs.push([source, target])
    }
    pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1])
    return { wikiId: id, nodes, links: pairs }
  }

  async pages(
    id: string,
    limit = DEFAULT_LIMIT,
    cursor?: string
  ): Promise<WikiPages> {
    await this.start()
    this.active(id)
    const all = this.repo.pages(id)
    const digest = sha256Hex(canonicalJson({ id, kind: 'pages' }))
    const epoch = this.repo.epoch()
    const offset = readOffsetCursor(cursor, digest, epoch)
    const page = all.slice(
      offset,
      offset + Math.min(limit, WIKI_LIST_LIMIT_MAX)
    )
    const next = offset + page.length
    return {
      pages: page.map(row => ({
        slug: row.slug,
        title: row.title,
        type: row.type,
        system: row.system,
        valid: row.valid,
        tags: row.tags,
        updated: row.updated
      })),
      nextCursor:
        next < all.length ? nextOffsetCursor(next, epoch, digest) : null
    }
  }
  async page(id: string, slug: string): Promise<WikiPage> {
    await this.start()
    const wiki = this.active(id)
    const row = this.repo.page(id, slug)
    if (!row) throw new WikiPageNotFoundError('Page not found.')
    const dir = this.files.dir(wiki.dirSlug)
    const read = await this.files.read(join(dir, `${slug}.md`))
    const body = read.ok ? parseWikiPage(read.text, true).body : ''
    const existing = new Set<string>()
    const sourcePages = new Set<string>()
    for (const page of this.repo.pages(id)) {
      if (!page.valid) continue
      existing.add(page.slug)
      if (page.type === 'source') sourcePages.add(page.slug)
    }
    const raw = new Set(
      (await this.files.list(join(dir, WIKI_RAW_DIR)).catch(() => []))
        .filter(entry => entry.kind === 'file')
        .map(entry => `${WIKI_RAW_DIR}/${entry.name}`)
    )
    return {
      wikiId: id,
      slug,
      title: row.title,
      type: row.type,
      system: row.system,
      valid: row.valid,
      errors: row.errors,
      tags: row.tags,
      created: row.created,
      updated: row.updated,
      sources: row.sources.map(ref =>
        ref.startsWith(`${WIKI_RAW_DIR}/`)
          ? { ref, kind: 'snapshot' as const, exists: raw.has(ref) }
          : { ref, kind: 'page' as const, exists: sourcePages.has(ref) }
      ),
      body,
      hash: row.hash,
      revision: wiki.revision,
      links: [...new Set(this.repo.outgoing(id, slug))].map(target => ({
        slug: target,
        resolved: existing.has(target)
      })),
      backlinks: this.repo.backlinks(id, slug)
    }
  }
  async snapshot(id: string, file: string): Promise<WikiSnapshot> {
    await this.start()
    const wiki = this.active(id)
    if (!WIKI_SNAPSHOT_FILE_PATTERN.test(file)) {
      throw new WikiInputError('Invalid snapshot name.')
    }
    const read = await this.files.read(
      join(this.files.dir(wiki.dirSlug), WIKI_RAW_DIR, file)
    )
    if (!read.ok) throw new WikiPageNotFoundError('Snapshot not found.')
    return this.snapshotData(id, file, read.text)
  }
  private snapshotData(id: string, file: string, text: string): WikiSnapshot {
    let body = text
    let source: Record<string, unknown> | null = null
    try {
      body = splitNote(text).body
      const value = noteProperties(text).find(
        item => item.key === 'githuman_source'
      )?.value
      source = isRecord(value) ? value : null
    } catch {
      source = null
    }
    const recorded = typeof source?.hash === 'string' ? source.hash : null
    const storageId =
      typeof source?.storageId === 'string' ? source.storageId : null
    const noteId = typeof source?.noteId === 'string' ? source.noteId : null
    return {
      wikiId: id,
      file,
      body,
      hash: sha256Hex(text),
      intact: recorded === null ? null : recorded === sha256Hex(body),
      note:
        storageId && noteId
          ? {
              storageId,
              noteId,
              path: typeof source?.path === 'string' ? source.path : '',
              exists: this.noteExists(storageId, noteId)
            }
          : null,
      ingestedAt:
        typeof source?.ingestedAt === 'string' ? source.ingestedAt : null
    }
  }
  async search(
    query: string,
    wikiIds: readonly string[] | null,
    limit = DEFAULT_LIMIT,
    cursor?: string
  ): Promise<WikiSearchResult> {
    await this.start()
    const text = query.trim()
    if (
      !text ||
      codepoints(text) > WIKI_SEARCH_QUERY_MAX ||
      text.includes('\u0000')
    ) {
      throw new WikiInputError(
        `The query must have 1 to ${WIKI_SEARCH_QUERY_MAX} characters.`
      )
    }
    if (!this.repo.searchAvailable) throw new WikiSearchUnavailableError()
    const normalized = normalizeSearch(text)
    const digest = sha256Hex(canonicalJson({ q: normalized, wikiIds }))
    const epoch = this.repo.epoch()
    const offset = readOffsetCursor(cursor, digest, epoch)
    const size = Math.min(limit, WIKI_LIST_LIMIT_MAX)
    const rows = this.repo.search(
      normalized,
      searchMatchExpression(searchTokens(text).map(token => [token])),
      wikiIds,
      offset,
      size + 1
    )
    const items = rows.slice(0, size).map(row => {
      const at = Math.max(0, normalizeSearch(row.plain).indexOf(normalized))
      const start = Math.max(0, at - SNIPPET_CHARS / 4)
      return {
        wikiId: row.wikiId,
        wikiName: row.wikiName,
        slug: row.slug,
        title: row.title,
        type: row.type,
        snippet: row.plain.slice(start, start + SNIPPET_CHARS)
      }
    })
    return {
      items,
      nextCursor:
        rows.length > size
          ? nextOffsetCursor(offset + size, epoch, digest)
          : null
    }
  }

  // Structure check

  /**
   * Level 1 check without an agent (ADR 0150, 0153): rescan, findings, rebuild index.
   * It runs in the queue of the wiki and writes only index.md and, when it changed, log.md.
   */
  async check(id: string): Promise<WikiCheck> {
    await this.start()
    this.active(id)
    const result = await this.serialize(id, async () => {
      await this.scan(id)
      const wiki = this.active(id)
      const dir = this.files.dir(wiki.dirSlug)
      const fixed = await this.repairTitles(id, dir)
      if (fixed.length) await this.scan(id)
      const pages = this.repo.pages(id)
      const findings = await this.findings(id, dir, pages)
      const index = indexText(wiki.language, pages)
      const current = await this.files.read(join(dir, 'index.md'))
      const rebuilt = !current.ok || current.text !== index
      const at = this.now().toISOString()
      if (rebuilt) await this.files.writeAtomic(dir, 'index.md', index)
      if (rebuilt || fixed.length) {
        const log = await this.files.read(join(dir, 'log.md'))
        if (log.ok) {
          const separator = log.text.endsWith('\n') ? '\n' : '\n\n'
          const entries = [
            ...(rebuilt ? [logEntry(at, 'check', 'index rebuilt')] : []),
            ...fixed.map(slug => logEntry(at, 'check', `title fixed: ${slug}`))
          ]
          await this.files.writeAtomic(
            dir,
            'log.md',
            log.text + separator + entries.join('')
          )
        }
        await this.scan(id)
      }
      return { findings, rebuilt, fixed, checkedAt: at }
    })
    if (result.rebuilt || result.fixed.length) this.changed(id)
    return {
      wikiId: id,
      findings: result.findings,
      indexRebuilt: result.rebuilt,
      fixedPages: result.fixed,
      checkedAt: result.checkedAt
    }
  }
  /**
   * Restores a missing title from the first H1 (ADR 0153 supplement). A page is
   * skipped when the file changed after the scan, so an outside edit is never lost.
   */
  private async repairTitles(id: string, dir: string): Promise<string[]> {
    const fixed: string[] = []
    for (const page of this.repo.pages(id)) {
      if (page.system || page.valid || page.errors.length !== 1) continue
      const file = join(dir, `${page.slug}.md`)
      const read = await this.files.read(file)
      if (!read.ok || sha256Hex(read.text) !== page.hash) continue
      const repaired = repairWikiTitle(read.text)
      if (repaired === null) continue
      await this.files.writeAtomic(dir, `${page.slug}.md`, repaired)
      fixed.push(page.slug)
    }
    return fixed
  }
  /**
   * Findings for a lint librarian: the level 1 report with page hashes and the
   * exact ranges of broken links. The queue of the wiki keeps it consistent.
   */
  async lintReport(id: string): Promise<WikiLintFinding[]> {
    await this.start()
    this.active(id)
    return this.serialize(id, async () => {
      await this.scan(id)
      const wiki = this.active(id)
      const dir = this.files.dir(wiki.dirSlug)
      const pages = this.repo.pages(id)
      const hashes = new Map(pages.map(page => [page.slug, page.hash]))
      const result: WikiLintFinding[] = []
      for (const item of await this.findings(id, dir, pages)) {
        const ranges: WikiLintFinding['ranges'] = []
        if (item.code === 'broken_link' && item.slug && item.target) {
          const read = await this.files.read(join(dir, `${item.slug}.md`))
          if (read.ok) {
            const body = parseWikiPage(read.text, true).body
            for (const link of parseWikiLinks(body)) {
              if (link.target !== item.target) continue
              ranges.push({
                start: link.start,
                end: link.end,
                text: body.slice(link.start, link.end)
              })
            }
          }
        }
        result.push({
          ...item,
          baseHash: item.slug ? (hashes.get(item.slug) ?? null) : null,
          ranges
        })
      }
      return result
    })
  }
  /**
   * Hash of every ordinary page file. It changes when a page changes, and the
   * rebuilt index and log do not change it. A report is stale when it differs.
   */
  async manifest(id: string): Promise<string> {
    await this.start()
    this.active(id)
    return this.serialize(id, async () => {
      await this.scan(id)
      return manifestOf(this.repo.pages(id))
    })
  }
  /** Slugs of valid ordinary pages. A structural edit may link only to them. */
  async existingSlugs(id: string): Promise<Set<string>> {
    await this.start()
    this.active(id)
    return new Set(
      this.repo
        .pages(id)
        .filter(page => page.valid && !page.system)
        .map(page => page.slug)
    )
  }
  private async findings(
    id: string,
    dir: string,
    pages: WikiPageRow[]
  ): Promise<WikiFinding[]> {
    const result: WikiFinding[] = []
    const bySlug = new Map(pages.map(page => [page.slug, page]))
    const regular = pages.filter(page => !page.system)
    const valid = regular.filter(page => page.valid)
    const raw = new Map(
      (await this.files.list(join(dir, WIKI_RAW_DIR)).catch(() => []))
        .filter(entry => entry.kind === 'file' && entry.name.endsWith('.md'))
        .map(entry => [`${WIKI_RAW_DIR}/${entry.name}`, entry.name])
    )
    for (const page of pages.filter(item => !item.valid)) {
      result.push(
        finding('invalid_page', page.slug, null, page.errors.join('; '))
      )
    }
    // Incoming links count only from ordinary pages; index links do not save an orphan.
    const incoming = new Map<string, Set<string>>()
    for (const link of this.repo.links(id)) {
      const source = bySlug.get(link.source)
      const target = bySlug.get(link.target)
      if (source && !source.system && !(target?.valid ?? false)) {
        result.push(
          finding(
            'broken_link',
            link.source,
            link.target,
            `[[${link.target}]] has no valid page.`
          )
        )
      }
      if (source && !source.system && link.source !== link.target) {
        let set = incoming.get(link.target)
        if (!set) incoming.set(link.target, (set = new Set()))
        set.add(link.source)
      }
    }
    for (const page of valid) {
      const links = incoming.get(page.slug)?.size ?? 0
      if (!links) {
        result.push(
          finding(
            'orphan',
            page.slug,
            null,
            'No ordinary page links to this page.',
            'warning'
          )
        )
      }
      if (!page.sources.length) {
        result.push(
          finding(
            'missing_provenance',
            page.slug,
            null,
            'The sources field is empty.'
          )
        )
      }
      for (const ref of page.sources) {
        const source = bySlug.get(ref)
        const ok =
          page.type === 'source'
            ? raw.has(ref)
            : source?.valid === true && source.type === 'source'
        if (!ok) {
          result.push(
            finding(
              'invalid_provenance',
              page.slug,
              ref,
              page.type === 'source'
                ? 'A source page must name an existing raw/<file>.md snapshot of this wiki.'
                : 'Sources must be slugs of existing source pages of this wiki.'
            )
          )
        }
      }
      if (page.created && page.updated && page.updated < page.created) {
        result.push(
          finding(
            'date_order',
            page.slug,
            null,
            'updated is earlier than created.'
          )
        )
      }
      if (
        page.type !== 'source' &&
        page.bodyChars < WIKI_SMALL_PAGE_CODEPOINTS &&
        links <= 1 &&
        page.sources.length <= 1
      ) {
        result.push(
          finding(
            'merge_candidate',
            page.slug,
            null,
            'A small, weakly linked page. Consider merging it.',
            'warning'
          )
        )
      }
    }
    for (const [ref, name] of raw) {
      const read = await this.files.read(join(dir, WIKI_RAW_DIR, name))
      if (!read.ok) continue
      if (this.snapshotData(id, name, read.text).intact === false) {
        result.push(
          finding(
            'raw_integrity',
            null,
            ref,
            'The snapshot body does not match its recorded hash.'
          )
        )
      }
    }
    return result.sort(
      (a, b) =>
        a.code.localeCompare(b.code) ||
        (a.slug ?? '').localeCompare(b.slug ?? '') ||
        (a.target ?? '').localeCompare(b.target ?? '')
    )
  }
}
