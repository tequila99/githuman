import PQueue from 'p-queue'
import { randomUUID } from 'node:crypto'
import type { ContentBlock } from '@agentclientprotocol/sdk'
import { Value } from '@sinclair/typebox/value'
import { stringify } from 'yaml'
import type { DatabaseSync } from 'node:sqlite'
import type { EventBus } from '../../event-bus.ts'
import { canonicalJson } from '../../../shared/utils/canonical-json.ts'
import { sha256Hex } from '../../utils/hash.ts'
import {
  WikiIngestRepository,
  type WikiOperationRow,
  type WikiOperationTargetRow,
  type WikiSourceRow
} from '../../repositories/wiki-ingest.repo.ts'
import {
  WikiAnswerExpiredError,
  WikiConflictError,
  WikiInputError,
  WikiNoWikisError,
  WikiOperationNotFoundError
} from '../../errors/wiki.ts'
import { ForbiddenError } from '../../errors/http.ts'
import type { WikiService } from './wiki.service.ts'
import type { NotesService } from '../notes.service.ts'
import type { AgentTemplateService } from '../agent-template.service.ts'
import type {
  AgentSession,
  AgentPermissionPolicy
} from '../agent/agent-session.ts'
import type { AgentSessionRegistry } from '../agent/session-registry.ts'
import { artifactPermissionCall } from '../../adapters/agents/artifact-permission.ts'
import type { TrustedLaunchKind } from '../../adapters/agents/trusted-launch.ts'
import {
  routePrompt,
  ingestPrompt,
  queryPrompt,
  answerIngestPrompt
} from './wiki-prompts.ts'
import { WikiQueryRepository } from '../../repositories/wiki-query.repo.ts'
import type { BusService } from '../bus.service.ts'
import { BUS_MAX_BODY_BYTES } from '../../../shared/bus/constants.ts'
import { DEFAULT_LIBRARIAN_ROLE } from '../../../shared/agent-templates/constants.ts'
import type {
  AgentLaunch,
  AgentStartChoice
} from '../../../shared/agent-templates/types.ts'
import { ArtifactToolSchemas } from '../../../shared/artifact-tools/schemas.ts'
import {
  WIKI_ANSWER_MAX_BYTES,
  WIKI_ANSWER_TTL_MS,
  WIKI_CHOICE_WAIT_MS,
  WIKI_IMAGE_MAX_BYTES,
  WIKI_IMAGES_TOTAL_MAX_BYTES,
  WIKI_INGEST_TIMEOUT_MS,
  WIKI_MAX_IMAGES,
  WIKI_QUERY_OUTBOX_RETRY_MS,
  WIKI_QUERY_TIMEOUT_MS,
  WIKI_REPORT_TTL_MS,
  WIKI_ROUTE_TIMEOUT_MS,
  WIKI_TARGETS_WAIT_MS
} from '../../../shared/wiki/constants.ts'
import { noteReferences } from '../../../shared/notes/references.ts'
import { noteAssetFormat } from '../../../shared/notes/asset-formats.ts'
import { isSystemSlug, isValidSlug } from '../../../shared/wiki/slug.ts'
import { parseWikiLinks } from '../../../shared/wiki/links.ts'
import type {
  StartWikiIngestInput,
  WikiAnswer,
  WikiCitation,
  WikiIngestReceipt,
  WikiOperation,
  WikiOperationTarget,
  WikiSaveAnswerInput,
  WikiSubmitAnswerInput,
  WikiToolCommitInput,
  WikiToolPutPageInput,
  WikiToolQueryInput,
  WikiToolReadSourceInput,
  WikiToolSubmitReportInput
} from '../../../shared/wiki/types.ts'
import { isRecord } from '../../../shared/utils/guards.ts'
import { errorMessage } from '../../../shared/utils/error-message.ts'

// One transcript keeps only the tail of the librarian history.
const TRANSCRIPT_LIMIT = 200
// A finished operation closes its session when the turn ends.
const PROMPT_TEXT_LIMIT = 200

interface TranscriptEntry {
  at: string
  kind: string
  text: string
}

interface StoredResult {
  report: string | null
  imagesSkipped: number
}

export interface WikiOperationsOptions {
  db: DatabaseSync
  wiki: WikiService
  notes: NotesService
  registry: AgentSessionRegistry
  templates: AgentTemplateService
  eventBus: EventBus
  bus?: BusService
  now?: () => Date
}

export interface WikiRequester {
  sessionId?: string
  deviceId?: string
}

interface StoredAnswer {
  text: string
  hash: string
  citations: WikiCitation[]
  expiresAt: string
}

/**
 * Coordinates ingest operations and the librarian sessions (ADR 0151).
 * The wiki service publishes files; this service owns phases, scope and reports.
 */
export class WikiOperationsService {
  private readonly wiki: WikiService
  private readonly notes: NotesService
  private readonly registry: AgentSessionRegistry
  private readonly templates: AgentTemplateService
  private readonly bus: EventBus
  private readonly ingest: WikiIngestRepository
  private readonly queries: WikiQueryRepository
  private readonly busService: BusService | undefined
  private readonly now: () => Date
  private readonly timers = new Map<string, NodeJS.Timeout>()
  private readonly outboxTimers = new Map<string, NodeJS.Timeout>()
  private readonly purgeTimers = new Map<string, NodeJS.Timeout>()
  // One target at a time per wiki, across every operation (ADR 0151).
  private readonly wikiQueues = new Map<string, PQueue>()
  private readonly queuedTargets = new Set<string>()
  private readonly targetDone = new Map<string, () => void>()
  private readonly promptKeys = new Map<string, string>()
  private readonly imageBlocks = new Map<string, ContentBlock[]>()
  private readonly imagesSkipped = new Map<string, number>()
  private readonly transcripts = new Map<string, TranscriptEntry[]>()
  private readonly closed = new Set<string>()

  constructor(options: WikiOperationsOptions) {
    this.wiki = options.wiki
    this.notes = options.notes
    this.registry = options.registry
    this.templates = options.templates
    this.bus = options.eventBus
    this.ingest = new WikiIngestRepository(options.db)
    this.queries = new WikiQueryRepository(options.db)
    this.busService = options.bus
    this.now = options.now ?? (() => new Date())
  }

  /** Stops timers and librarian sessions when the server closes. */
  close(): void {
    for (const id of this.timers.keys()) this.clearTimer(id)
    for (const timer of this.outboxTimers.values()) clearTimeout(timer)
    this.outboxTimers.clear()
    for (const timer of this.purgeTimers.values()) clearTimeout(timer)
    this.purgeTimers.clear()
    for (const operation of this.ingest.operations()) {
      if (operation.sessionId) this.registry.close(operation.sessionId)
    }
  }

  /** Marks lost queries interrupted, then retries durable query results. */
  recoverOutbox(): void {
    const at = this.now().toISOString()
    this.purgeExpiredAnswers()
    for (const operation of this.ingest.operations()) {
      if (
        operation.kind !== 'query' ||
        !['awaiting_choice', 'queued', 'running'].includes(operation.state)
      ) {
        continue
      }
      this.ingest.updateOperation(operation.id, {
        state: 'interrupted',
        phase: 'interrupted',
        error: 'The server restarted during the query.',
        finishedAt: at
      })
      this.queueQueryResult(
        { ...operation, error: 'The server restarted during the query.' },
        'interrupted',
        'The server restarted during the query.'
      )
    }
    // A retry that is not due yet needs a new timer: restart dropped the old one.
    const now = this.now().getTime()
    for (const outbox of this.queries.pendingOutbox()) {
      const due = outbox.nextAttemptAt ? Date.parse(outbox.nextAttemptAt) : now
      if (due <= now) {
        this.flushOutbox(outbox.operationId)
      } else {
        this.armOutbox(outbox.operationId, due - now)
      }
    }
  }

  async list(activeOnly = false): Promise<WikiOperation[]> {
    const rows = this.ingest.operations()
    return Promise.all(
      rows
        .filter(row =>
          activeOnly
            ? !['completed', 'failed', 'cancelled', 'interrupted'].includes(
                row.state
              )
            : true
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(row => this.view(row))
    )
  }

  async get(id: string): Promise<WikiOperation> {
    const row = this.ingest.operation(id)
    if (!row) throw new WikiOperationNotFoundError('Operation not found.')
    return this.view(row)
  }

  async transcript(id: string): Promise<{ entries: TranscriptEntry[] }> {
    if (!this.ingest.operation(id)) {
      throw new WikiOperationNotFoundError('Operation not found.')
    }
    return { entries: this.transcripts.get(id) ?? [] }
  }

  /** Starts one ingest. The note is frozen before any session starts. */
  async start(
    input: StartWikiIngestInput,
    deviceId?: string
  ): Promise<WikiOperation> {
    if (!this.notes.identity.catalog.storageId) {
      throw new WikiInputError('Notes storage is unavailable.')
    }
    const digest = sha256Hex(
      canonicalJson({
        kind: input.kind,
        note: input.note,
        wikiIds: input.wikiIds ?? null,
        auto: Boolean(input.auto),
        launch: input.launch ?? null
      })
    )
    const existing = this.ingest.operationByRequest(input.requestId)
    if (existing) {
      if (existing.requestDigest !== digest) {
        throw new WikiConflictError(
          'This requestId was used with other parameters.'
        )
      }
      return this.view(existing)
    }
    if (!input.wikiIds?.length && !input.auto) {
      throw new WikiInputError('Set wikiIds or auto=true.')
    }
    const note = await this.notes.identity.readId(
      input.note.noteId,
      input.note.storageId
    )
    const sourceStorage = note.storageId ?? input.note.storageId
    const sourceId = note.id ?? input.note.noteId
    const wikiIds = input.wikiIds ?? []
    for (const id of wikiIds) await this.wiki.get(id)
    const staged = wikiIds.length
      ? await this.wiki.freezeSource(wikiIds[0], {
          storageId: sourceStorage,
          id: sourceId,
          path: note.path,
          text: note.text
        })
      : await this.wiki.freezeRoutingSource({
          storageId: sourceStorage,
          id: sourceId,
          path: note.path,
          text: note.text
        })
    const at = this.now().toISOString()
    const operation: WikiOperationRow = {
      id: randomUUID(),
      kind: 'ingest',
      state: 'queued',
      phase: input.auto ? 'routing' : 'queued',
      requestId: input.requestId,
      requestDigest: digest,
      wikiIds,
      question: null,
      sourceKind: 'note',
      currentWikiId: null,
      noteRef: {
        storageId: sourceStorage,
        noteId: sourceId,
        path: note.path
      },
      sourceId: staged.id,
      sourceOriginId: null,
      sourceFile: staged.file,
      sourceText: staged.text,
      sourceHash: staged.hash,
      sourceNotePath: note.path,
      presetId: null,
      launch: null,
      sessionId: null,
      requester: deviceId ? { deviceId } : null,
      routeProposal: null,
      result: null,
      answerText: null,
      answerHash: null,
      citations: null,
      error: null,
      createdAt: at,
      startedAt: null,
      finishedAt: null,
      expiresAt: null
    }
    this.ingest.insertOperation(operation)
    this.ingest.putTargets(
      wikiIds.map(wikiId => this.target(operation.id, wikiId, 'pending'))
    )
    const launch = input.launch
      ? await this.resolveChoice(input.launch)
      : await this.defaultLaunch()
    if (!launch) {
      this.ingest.updateOperation(operation.id, { state: 'awaiting_choice' })
      this.arm(operation.id, WIKI_CHOICE_WAIT_MS, () =>
        this.cancelInternal(operation.id, 'No librarian was chosen in time.')
      )
      this.changed(operation.id, 'awaiting_choice')
      return this.get(operation.id)
    }
    this.ingest.updateOperation(operation.id, {
      presetId: launch.presetId,
      launch: launch.launch ?? null
    })
    void this.begin(operation.id, deviceId)
    return this.get(operation.id)
  }

  /**
   * Starts a query. Omitted wikiIds freeze every active wiki now, so later
   * wikis cannot widen the scope (ADR 0152).
   */
  async startQuery(
    input: WikiToolQueryInput,
    requester: WikiRequester
  ): Promise<WikiOperation> {
    await this.wiki.start()
    const question = input.question.trim()
    if (!question) throw new WikiInputError('The question is empty.')
    const digest = sha256Hex(
      canonicalJson({
        kind: 'query',
        question,
        wikiIds: input.wikiIds ?? null
      })
    )
    const existing = this.ingest.operationByRequest(input.requestId)
    if (existing) {
      if (existing.requestDigest !== digest) {
        throw new WikiConflictError(
          'This requestId was used with other parameters.'
        )
      }
      return this.get(existing.id)
    }
    let wikiIds = input.wikiIds ? [...input.wikiIds] : []
    if (!input.wikiIds) {
      wikiIds = (await this.wiki.list()).wikis.map(wiki => wiki.id)
    }
    if (!wikiIds.length) throw new WikiNoWikisError()
    for (const wikiId of wikiIds) await this.wiki.get(wikiId)
    const at = this.now().toISOString()
    const operation: WikiOperationRow = {
      id: randomUUID(),
      kind: 'query',
      state: 'queued',
      phase: 'querying',
      requestId: input.requestId,
      requestDigest: digest,
      wikiIds,
      question,
      sourceKind: 'note',
      currentWikiId: null,
      noteRef: null,
      sourceId: null,
      sourceOriginId: null,
      sourceFile: null,
      sourceText: null,
      sourceHash: null,
      sourceNotePath: null,
      presetId: null,
      launch: null,
      sessionId: null,
      requester: requesterOf(requester),
      routeProposal: null,
      result: null,
      answerText: null,
      answerHash: null,
      citations: null,
      error: null,
      createdAt: at,
      startedAt: null,
      finishedAt: null,
      expiresAt: null
    }
    this.ingest.insertOperation(operation)
    const launch = await this.defaultLaunch()
    if (!launch) {
      this.ingest.updateOperation(operation.id, { state: 'awaiting_choice' })
      this.arm(operation.id, WIKI_CHOICE_WAIT_MS, () =>
        this.cancelInternal(operation.id, 'No librarian was chosen in time.')
      )
      this.changed(operation.id, 'awaiting_choice')
      return this.get(operation.id)
    }
    this.ingest.updateOperation(operation.id, {
      presetId: launch.presetId,
      launch: launch.launch ?? null
    })
    void this.begin(operation.id, requester.deviceId)
    return this.get(operation.id)
  }

  /**
   * Saves the still available server answer as an ordinary ingest source.
   * The answer bytes and citations leave the query TTL at this commit.
   */
  async saveAnswer(
    id: string,
    input: WikiSaveAnswerInput,
    requester: WikiRequester
  ): Promise<WikiOperation> {
    const digest = sha256Hex(
      canonicalJson({
        kind: 'save_answer',
        queryId: id,
        wikiIds: input.wikiIds
      })
    )
    const existing = this.ingest.operationByRequest(input.requestId)
    if (existing) {
      if (existing.requestDigest !== digest) {
        throw new WikiConflictError(
          'This requestId was used with other parameters.'
        )
      }
      return this.get(existing.id)
    }
    const source = this.required(id)
    if (source.kind !== 'query') {
      throw new WikiInputError('Only a query answer can be saved.')
    }
    const answer = this.answerOf(source)
    if (!answer) throw new WikiAnswerExpiredError('The answer expired.')
    for (const wikiId of input.wikiIds) await this.wiki.get(wikiId)
    const at = this.now().toISOString()
    const answerHash = answer.hash
    const file = `${at.slice(0, 10)}-answer-${answerHash.slice(0, 12)}.md`
    const text = answerSourceText(
      {
        queryId: source.id,
        answerHash,
        question: source.question ?? '',
        citations: answer.citations
      },
      answer.text
    )
    const operation: WikiOperationRow = {
      id: randomUUID(),
      kind: 'save_answer',
      state: 'queued',
      phase: 'ingesting',
      requestId: input.requestId,
      requestDigest: digest,
      wikiIds: [...input.wikiIds],
      question: source.question,
      sourceKind: 'query-answer',
      currentWikiId: null,
      noteRef: null,
      sourceId: randomUUID(),
      sourceOriginId: source.id,
      sourceFile: file,
      sourceText: text,
      sourceHash: answerHash,
      sourceNotePath: null,
      presetId: null,
      launch: null,
      sessionId: null,
      requester: requesterOf(requester),
      routeProposal: null,
      result: null,
      answerText: null,
      answerHash: null,
      citations: null,
      error: null,
      createdAt: at,
      startedAt: null,
      finishedAt: null,
      expiresAt: null
    }
    this.ingest.insertOperation(operation)
    this.ingest.putTargets(
      operation.wikiIds.map(wikiId =>
        this.target(operation.id, wikiId, 'pending')
      )
    )
    const launch = await this.defaultLaunch()
    if (!launch) {
      this.ingest.updateOperation(operation.id, { state: 'awaiting_choice' })
      this.arm(operation.id, WIKI_CHOICE_WAIT_MS, () =>
        this.cancelInternal(operation.id, 'No librarian was chosen in time.')
      )
      this.changed(operation.id, 'awaiting_choice')
      return this.get(operation.id)
    }
    this.ingest.updateOperation(operation.id, {
      presetId: launch.presetId,
      launch: launch.launch ?? null
    })
    void this.begin(operation.id, requester.deviceId)
    return this.get(operation.id)
  }

  /** Resolves the user's librarian choice. Null cancels the operation. */
  async choose(
    id: string,
    choice: AgentStartChoice | null
  ): Promise<WikiOperation> {
    const operation = this.required(id)
    if (operation.state !== 'awaiting_choice') {
      throw new WikiConflictError('The operation no longer awaits a choice.')
    }
    if (!choice) {
      await this.cancelInternal(id, 'Cancelled by user.')
      return this.get(id)
    }
    const launch = await this.resolveChoice(choice)
    this.ingest.updateOperation(id, {
      presetId: launch.presetId,
      launch: launch.launch ?? null,
      state: 'queued',
      phase:
        operation.phase === 'routing'
          ? 'routing'
          : operation.kind === 'query'
            ? 'querying'
            : operation.kind === 'save_answer'
              ? 'ingesting'
              : 'queued'
    })
    this.clearTimer(id)
    void this.begin(id)
    return this.get(id)
  }

  /** Confirms targets proposed by the routing step and starts the ingest. */
  async confirmTargets(
    id: string,
    input: {
      wikiIds: string[]
      newWiki?: {
        requestId: string
        name: string
        description?: string
        language: 'en' | 'ru'
        newPageLimit?: number
      }
    }
  ): Promise<WikiOperation> {
    const operation = this.required(id)
    if (operation.state !== 'awaiting_targets') {
      throw new WikiConflictError('The operation does not await targets.')
    }
    let wikiIds = [...input.wikiIds]
    if (input.newWiki) {
      const created = await this.wiki.create(
        {
          requestId: input.newWiki.requestId,
          name: input.newWiki.name,
          description: input.newWiki.description,
          language: input.newWiki.language,
          newPageLimit: input.newWiki.newPageLimit
        },
        'user'
      )
      wikiIds = [...new Set([...wikiIds, created.id])]
    }
    if (!wikiIds.length) throw new WikiInputError('Choose at least one wiki.')
    for (const wikiId of wikiIds) await this.wiki.get(wikiId)
    this.ingest.transaction(() => {
      for (const target of this.ingest.targets(id)) {
        if (!wikiIds.includes(target.wikiId)) {
          this.ingest.putTarget({
            ...target,
            state: 'cancelled',
            phase: 'targets',
            updatedAt: this.now().toISOString()
          })
        }
      }
      for (const wikiId of wikiIds) {
        this.ingest.putTarget(this.target(id, wikiId, 'pending'))
      }
      this.ingest.updateOperation(id, {
        wikiIds,
        routeProposal: null,
        state: 'queued',
        phase: 'ingesting'
      })
    })
    this.clearTimer(id)
    await this.advance(id)
    return this.get(id)
  }

  async cancel(id: string): Promise<WikiOperation> {
    await this.cancelInternal(id, 'Cancelled by user.')
    return this.get(id)
  }

  /** A deleted wiki cancels every operation that still targets it. */
  async cancelForWiki(wikiId: string): Promise<void> {
    for (const operation of this.ingest.operations()) {
      if (!operation.wikiIds.includes(wikiId)) continue
      if (
        ['completed', 'failed', 'cancelled', 'interrupted'].includes(
          operation.state
        )
      ) {
        continue
      }
      await this.cancelInternal(operation.id, 'A target wiki was deleted.')
    }
  }

  // MCP operations: the route calls these for a wiki session.

  async readSource(
    input: WikiToolReadSourceInput,
    sessionId: string
  ): Promise<{
    text: string
    offset: number
    nextOffset: number
    total: number
  }> {
    this.assertTool(input.operationId, sessionId, 'wiki.read_source', input)
    return this.wiki.sourceChunk(
      input.operationId,
      input.offset ?? 0,
      input.length
    )
  }

  async proposeTargets(input: unknown, sessionId: string): Promise<unknown> {
    const operation = this.operationForTool(sessionId, 'wiki.propose_targets')
    if (!isRecord(input) || input.operationId !== operation.id) {
      throw new ForbiddenError('The target proposal is out of scope.')
    }
    const schema = ArtifactToolSchemas['wiki.propose_targets']
    if (!Value.Check(schema, input)) {
      throw new WikiInputError('Invalid target proposal.')
    }
    const wikiIds = input.wikiIds
    for (const wikiId of wikiIds) await this.wiki.get(wikiId)
    const newWiki = isRecord(input.newWiki)
      ? {
          name: input.newWiki.name,
          description: input.newWiki.description ?? '',
          language: input.newWiki.language === 'ru' ? 'ru' : 'en'
        }
      : null
    this.ingest.updateOperation(operation.id, {
      state: 'awaiting_targets',
      phase: 'awaiting_targets',
      routeProposal: {
        wikiIds,
        newWiki,
        reason: input.reason
      }
    })
    this.arm(operation.id, WIKI_TARGETS_WAIT_MS, () =>
      this.cancelInternal(operation.id, 'Targets were not confirmed in time.')
    )
    this.changed(operation.id, 'awaiting_targets')
    return { operationId: operation.id, state: 'awaiting_targets' }
  }

  async putPage(
    input: WikiToolPutPageInput,
    sessionId: string
  ): Promise<unknown> {
    this.assertTool(input.operationId, sessionId, 'wiki.put_page', input)
    if (input.wikiId !== this.required(input.operationId).currentWikiId) {
      throw new ForbiddenError('This wiki is not the current ingest target.')
    }
    if (
      !isValidSlug(input.slug) ||
      isSystemSlug(input.slug) ||
      input.slug.length > 50
    ) {
      throw new WikiInputError(
        'The slug must be a new ordinary page slug, at most 50 characters.'
      )
    }
    const current = await this.wiki.pageHash(input.wikiId, input.slug)
    if (input.baseHash !== undefined && input.baseHash !== current) {
      throw new WikiConflictError('The page changed. Read it again.')
    }
    this.ingest.putDraft({
      operationId: input.operationId,
      wikiId: input.wikiId,
      slug: input.slug,
      baseHash: current,
      isNew: current === null,
      payload: {
        title: input.title,
        type: input.type,
        tags: input.tags,
        sources: input.sources,
        body: input.body
      }
    })
    this.record(input.operationId, 'draft', input.slug)
    return { slug: input.slug, isNew: current === null, baseHash: current }
  }

  async commit(
    input: WikiToolCommitInput,
    sessionId: string
  ): Promise<unknown> {
    this.assertTool(input.operationId, sessionId, 'wiki.commit', input)
    const operation = this.required(input.operationId)
    if (input.wikiId !== operation.currentWikiId) {
      throw new ForbiddenError('This wiki is not the current ingest target.')
    }
    const receipt = await this.wiki.publish(input.operationId, input.wikiId)
    this.committed(operation.id, input.wikiId, receipt)
    this.record(operation.id, 'commit', input.wikiId)
    return receipt
  }

  async submitReport(
    input: WikiToolSubmitReportInput,
    sessionId: string
  ): Promise<unknown> {
    this.assertTool(input.operationId, sessionId, 'wiki.submit_report', input)
    const result = this.result(this.required(input.operationId))
    this.ingest.updateOperation(input.operationId, {
      result: { ...result, report: input.report }
    })
    this.record(input.operationId, 'report', input.report.slice(0, 200))
    this.changed(input.operationId, 'running')
    return { operationId: input.operationId, stored: true }
  }

  /** Reads one page for a session and records the exact version of a query read. */
  async readPage(
    input: { wikiId: string; slug: string },
    sessionId: string
  ): Promise<unknown> {
    const page = await this.wiki.page(input.wikiId, input.slug)
    const operation = this.ingest
      .operations()
      .find(row => row.sessionId === sessionId && row.kind === 'query')
    if (
      operation &&
      operation.state === 'running' &&
      operation.phase === 'querying' &&
      operation.wikiIds.includes(input.wikiId)
    ) {
      this.queries.recordRead({
        operationId: operation.id,
        wikiId: input.wikiId,
        slug: input.slug,
        hash: page.hash,
        revision: page.revision,
        readAt: this.now().toISOString()
      })
    }
    return page
  }

  async submitAnswer(
    input: WikiSubmitAnswerInput,
    sessionId: string
  ): Promise<unknown> {
    // A repeated call with the same answer returns the first result unchanged.
    const finished = this.ingest.operation(input.operationId)
    if (
      finished?.kind === 'query' &&
      finished.state === 'completed' &&
      finished.sessionId === sessionId &&
      finished.answerHash === sha256Hex(input.body)
    ) {
      return this.get(finished.id)
    }
    this.assertTool(input.operationId, sessionId, 'wiki.submit_answer', input)
    const operation = this.required(input.operationId)
    if (operation.kind !== 'query') {
      throw new ForbiddenError('This operation is not a query.')
    }
    const bytes = Buffer.byteLength(input.body, 'utf8')
    if (!input.body.trim() || bytes > WIKI_ANSWER_MAX_BYTES) {
      throw new WikiInputError(
        'The answer must not be blank or exceed 240 KiB.'
      )
    }
    const citations = this.verifiedCitations(operation, input.citations)
    this.checkAnswerLinks(operation, input.body, citations)
    const hash = sha256Hex(input.body)
    const at = this.now()
    const answer: StoredAnswer = {
      text: input.body,
      hash,
      citations,
      expiresAt: new Date(at.getTime() + WIKI_ANSWER_TTL_MS).toISOString()
    }
    // Only a chat requester gets a bus message. A UI query has no recipient.
    const recipient = requesterSessionId(operation.requester)
    if (recipient) {
      const body = queryAnswerBody(operation, answer)
      if (Buffer.byteLength(body, 'utf8') > BUS_MAX_BODY_BYTES) {
        throw new WikiInputError(
          'The answer and its citations exceed the bus message limit. Shorten the answer.'
        )
      }
      this.queries.transaction(() => {
        this.ingest.updateOperation(operation.id, {
          ...answerColumns(answer),
          state: 'completed',
          phase: 'completed',
          finishedAt: at.toISOString(),
          expiresAt: answer.expiresAt
        })
        this.queries.putOutbox({
          operationId: operation.id,
          recipientSessionId: recipient,
          body,
          state: 'pending',
          attempts: 0,
          nextAttemptAt: null,
          error: null,
          createdAt: at.toISOString(),
          updatedAt: at.toISOString(),
          deliveredAt: null
        })
      })
    } else {
      this.ingest.updateOperation(operation.id, {
        ...answerColumns(answer),
        state: 'completed',
        phase: 'completed',
        finishedAt: at.toISOString(),
        expiresAt: answer.expiresAt
      })
    }
    this.clearTimer(operation.id)
    this.armPurge(operation.id, WIKI_ANSWER_TTL_MS)
    this.closed.add(operation.id)
    if (operation.sessionId) this.registry.close(operation.sessionId)
    this.record(
      operation.id,
      'answer',
      `${bytes} bytes, ${citations.length} citations`
    )
    this.changed(operation.id, 'completed')
    this.flushOutbox(operation.id)
    return this.get(operation.id)
  }

  // Lifecycle

  private async begin(id: string, deviceId?: string): Promise<void> {
    const operation = this.required(id)
    try {
      this.ingest.updateOperation(id, {
        state: 'running',
        startedAt: operation.startedAt ?? this.now().toISOString(),
        error: null
      })
      if (operation.phase === 'routing') {
        this.startSession(operation, deviceId)
        this.arm(id, WIKI_ROUTE_TIMEOUT_MS, () =>
          this.failInternal(id, 'Routing timed out.')
        )
      } else if (operation.kind === 'query') {
        this.startSession(operation, deviceId)
        this.arm(id, WIKI_QUERY_TIMEOUT_MS, () =>
          this.failInternal(id, 'Query timed out.')
        )
      } else {
        await this.advance(id, deviceId)
      }
    } catch (error) {
      this.failInternal(id, errorMessage(error))
    }
  }

  private startSession(
    operation: WikiOperationRow,
    deviceId?: string
  ): AgentSession {
    if (!operation.presetId) {
      throw new WikiInputError('The operation has no librarian preset.')
    }
    const holder: { session?: AgentSession } = {}
    const presetId = operation.presetId
    const policy = this.policy(
      operation.id,
      () => holder.session?.id ?? '',
      () => holder.session?.trustedLaunchKind
    )
    const active = this.registry.create(
      presetId,
      null,
      'Wiki ingest',
      deviceId,
      policy,
      'wiki',
      launchOf(operation)
    )
    holder.session = active
    this.ingest.updateOperation(operation.id, { sessionId: active.id })
    active.onEvent(({ event }) => {
      if (event.type === 'tool') {
        this.record(
          operation.id,
          'tool',
          `${event.title ?? 'tool'} ${event.status ?? ''}`.trim()
        )
      } else if (event.type === 'message') {
        this.record(operation.id, event.role, event.text)
      } else if (event.type === 'status') {
        if (event.status === 'ready') this.flush(operation.id)
        if (event.status === 'closed' && !this.closed.has(operation.id)) {
          this.stopped(operation.id, event.error)
        }
      } else if (event.type === 'stop') {
        this.stopped(operation.id, undefined)
      } else if (event.type === 'error') {
        this.stopped(operation.id, event.message)
      }
    })
    if (active.status === 'ready') this.flush(operation.id)
    return active
  }

  private flush(id: string): void {
    const operation = this.required(id)
    if (!operation.sessionId || operation.state !== 'running') return
    const session = this.registry.get(operation.sessionId)
    if (!session || session.status !== 'ready') return
    const key = `${operation.phase}:${operation.currentWikiId ?? ''}`
    if (this.promptKeys.get(id) === key) return
    let text: string
    try {
      if (operation.phase === 'routing') {
        text = routePrompt(operation)
      } else if (operation.kind === 'query') {
        this.promptKeys.set(id, key)
        void Promise.all(operation.wikiIds.map(wikiId => this.wiki.get(wikiId)))
          .then(wikis => {
            this.send(
              operation,
              session,
              queryPrompt(operation, wikis, operation.question ?? '')
            )
            return undefined
          })
          .catch(error => this.failInternal(id, errorMessage(error)))
        return
      } else {
        if (!operation.currentWikiId) return
        this.promptKeys.set(id, key)
        void this.wiki
          .get(operation.currentWikiId)
          .then(item => {
            const prompt =
              operation.kind === 'save_answer'
                ? answerIngestPrompt(
                    operation,
                    item,
                    operation.sourceFile ?? ''
                  )
                : ingestPrompt(operation, item, operation.sourceFile ?? '')
            this.send(operation, session, prompt)
            return undefined
          })
          .catch(error => this.failInternal(id, errorMessage(error)))
        return
      }
      this.promptKeys.set(id, key)
      this.send(operation, session, text)
    } catch (error) {
      this.failInternal(id, errorMessage(error))
    }
  }

  private send(
    operation: WikiOperationRow,
    session: AgentSession,
    text: string
  ): void {
    this.record(operation.id, 'prompt', text.slice(0, PROMPT_TEXT_LIMIT))
    const cached = this.imageBlocks.get(operation.id)
    if (cached || !session.supportsImages || operation.phase !== 'ingesting') {
      session.prompt([{ type: 'text', text }, ...(cached ?? [])], { text })
      return
    }
    void this.readImages(operation)
      .then(images => {
        this.imageBlocks.set(operation.id, images.blocks)
        this.imagesSkipped.set(operation.id, images.skipped)
        if (session.status !== 'ready') {
          this.promptKeys.delete(operation.id)
          return undefined
        }
        session.prompt([{ type: 'text', text }, ...images.blocks], { text })
        return undefined
      })
      .catch(error => this.failInternal(operation.id, errorMessage(error)))
  }

  /** Images from the staged note. Only local note resources, never the network. */
  private async readImages(operation: WikiOperationRow): Promise<{
    blocks: ContentBlock[]
    skipped: number
  }> {
    const refs = noteReferences(operation.sourceText ?? '').filter(
      ref => ref.image
    )
    const blocks: ContentBlock[] = []
    let skipped = 0
    let total = 0
    for (const ref of refs) {
      if (blocks.length >= WIKI_MAX_IMAGES) {
        skipped++
        continue
      }
      const id = assetId(ref.href)
      const format = id ? noteAssetFormat(id.split('.').at(-1)) : undefined
      if (!id || !format || format.display !== 'image') {
        skipped++
        continue
      }
      try {
        const stream = await this.notes.repository.readAsset(id)
        const chunks: Buffer[] = []
        for await (const chunk of stream) {
          chunks.push(Buffer.from(chunk))
        }
        const bytes = Buffer.concat(chunks)
        if (
          bytes.length > WIKI_IMAGE_MAX_BYTES ||
          total + bytes.length > WIKI_IMAGES_TOTAL_MAX_BYTES
        ) {
          skipped++
          continue
        }
        total += bytes.length
        blocks.push({
          type: 'image',
          data: bytes.toString('base64'),
          mimeType: format.mime,
          uri: ref.href
        })
      } catch {
        skipped++
      }
    }
    return { blocks, skipped }
  }

  /** Runs the next pending target, or finishes when nothing is left. */
  private async advance(id: string, deviceId?: string): Promise<void> {
    const operation = this.required(id)
    if (operation.state !== 'running' && operation.state !== 'queued') return
    const targets = this.ingest.targets(id)
    const running = targets.find(target => target.state === 'running')
    if (running) {
      this.ingest.putTarget({
        ...running,
        state: 'failed',
        phase: 'failed',
        error: 'The librarian stopped before commit.',
        updatedAt: this.now().toISOString()
      })
      for (const target of targets.filter(item => item.state === 'pending')) {
        this.ingest.putTarget({
          ...target,
          state: 'cancelled',
          phase: 'cancelled',
          updatedAt: this.now().toISOString()
        })
      }
      this.finish(id, 'failed', 'The librarian stopped before commit.')
      return
    }
    for (const next of targets.filter(item => item.state === 'pending')) {
      const duplicate = this.duplicate(operation, next.wikiId)
      if (duplicate) {
        this.ingest.putTarget({
          ...next,
          state: 'skipped',
          phase: 'deduplicated',
          sourceId: duplicate.id,
          receipt: {
            sourceId: duplicate.id,
            sourceFile: duplicate.file,
            pagesCreated: [],
            pagesUpdated: [],
            backlinks: [],
            imagesSkipped: 0,
            logRotated: false
          },
          updatedAt: this.now().toISOString()
        })
        continue
      }
      this.enqueueTarget(id, next.wikiId, deviceId)
      return
    }
    this.finish(id, 'completed')
  }

  /** Waits for the per-wiki queue, then prompts the librarian for one target. */
  private enqueueTarget(
    operationId: string,
    wikiId: string,
    deviceId?: string
  ): void {
    const key = `${operationId}:${wikiId}`
    if (this.queuedTargets.has(key)) return
    this.queuedTargets.add(key)
    let queue = this.wikiQueues.get(wikiId)
    if (!queue) {
      queue = new PQueue({ concurrency: 1 })
      this.wikiQueues.set(wikiId, queue)
    }
    void queue.add(async () => {
      const operation = this.ingest.operation(operationId)
      const target = this.ingest.target(operationId, wikiId)
      if (!operation || !target || target.state !== 'pending') {
        this.queuedTargets.delete(key)
        return
      }
      this.ingest.putTarget({
        ...target,
        state: 'running',
        phase: 'ingesting',
        updatedAt: this.now().toISOString()
      })
      this.ingest.updateOperation(operationId, {
        state: 'running',
        phase: 'ingesting',
        currentWikiId: wikiId
      })
      this.promptKeys.delete(operationId)
      this.arm(operationId, WIKI_INGEST_TIMEOUT_MS, () =>
        this.failTargetInternal(operationId, wikiId, 'Ingest timed out.')
      )
      this.changed(operationId, 'running')
      if (!operation.sessionId || !this.registry.get(operation.sessionId)) {
        this.startSession(this.required(operationId), deviceId)
      } else {
        this.flush(operationId)
      }
      await new Promise<void>(resolve => {
        this.targetDone.set(key, resolve)
      })
    })
  }

  private settleTarget(operationId: string, wikiId: string): void {
    const key = `${operationId}:${wikiId}`
    this.queuedTargets.delete(key)
    this.targetDone.get(key)?.()
    this.targetDone.delete(key)
  }

  private stopped(id: string, reason: string | undefined): void {
    const operation = this.ingest.operation(id)
    if (!operation || this.closed.has(id)) return
    if (operation.state === 'awaiting_targets') {
      if (operation.sessionId && !this.registry.get(operation.sessionId)) {
        this.failInternal(id, 'The librarian session closed before targets.')
      }
      return
    }
    if (operation.state !== 'running') return
    if (operation.kind === 'query') {
      this.failInternal(
        id,
        reason ?? 'The librarian stopped before the answer.'
      )
      return
    }
    if (operation.phase !== 'ingesting') {
      this.failInternal(id, reason ?? 'The librarian stopped during routing.')
      return
    }
    void this.advance(id)
  }

  private committed(
    id: string,
    wikiId: string,
    receipt: WikiIngestReceipt
  ): void {
    this.putReceipt(id, wikiId, receipt)
    this.changed(id, 'running')
  }

  private putReceipt(
    id: string,
    wikiId: string,
    receipt: WikiIngestReceipt
  ): void {
    const target = this.ingest.target(id, wikiId)
    if (!target) return
    this.ingest.putTarget({
      ...target,
      state: target.state === 'skipped' ? 'skipped' : 'committed',
      phase: target.state === 'skipped' ? 'deduplicated' : 'committed',
      sourceId: receipt?.sourceId ?? target.sourceId,
      receipt,
      error: null,
      updatedAt: this.now().toISOString()
    })
    this.settleTarget(id, wikiId)
    void this.advance(id)
  }

  private failTargetInternal(id: string, wikiId: string, reason: string): void {
    const target = this.ingest.target(id, wikiId)
    if (target) {
      this.ingest.putTarget({
        ...target,
        state: 'failed',
        phase: 'failed',
        error: reason,
        updatedAt: this.now().toISOString()
      })
    }
    this.settleTarget(id, wikiId)
    this.finish(id, 'failed', reason)
  }

  private failInternal(id: string, reason: string): void {
    const operation = this.ingest.operation(id)
    if (!operation) return
    this.ingest.updateOperation(id, {
      error: reason,
      finishedAt: this.now().toISOString()
    })
    this.finish(id, 'failed', reason)
  }

  private async cancelInternal(id: string, reason: string): Promise<void> {
    const operation = this.ingest.operation(id)
    if (!operation) throw new WikiOperationNotFoundError('Operation not found.')
    if (
      ['completed', 'failed', 'cancelled', 'interrupted'].includes(
        operation.state
      )
    ) {
      return
    }
    this.ingest.updateOperation(id, { error: reason })
    this.finish(id, 'cancelled', reason)
  }

  private finish(
    id: string,
    state: 'completed' | 'failed' | 'cancelled' | 'interrupted',
    reason?: string
  ): void {
    const operation = this.ingest.operation(id)
    if (!operation) return
    const now = this.now()
    const at = now.toISOString()
    const targets = this.ingest.targets(id)
    const committed = targets.filter(target =>
      ['committed', 'skipped'].includes(target.state)
    ).length
    const finalState = state === 'failed' && committed > 0 ? 'completed' : state
    const result = this.result(operation)
    this.ingest.updateOperation(id, {
      state: finalState,
      phase: finalState,
      currentWikiId: null,
      result: {
        ...result,
        imagesSkipped: this.imagesSkipped.get(id) ?? result.imagesSkipped
      },
      finishedAt: at,
      expiresAt: new Date(now.getTime() + WIKI_REPORT_TTL_MS).toISOString(),
      ...(reason ? { error: reason } : {})
    })
    this.clearTimer(id)
    this.closed.add(id)
    for (const target of targets) this.settleTarget(id, target.wikiId)
    if (operation.sessionId) this.registry.close(operation.sessionId)
    this.changed(id, finalState)
    if (operation.kind === 'query') {
      this.queueQueryResult(operation, finalState, reason)
    }
  }

  // Tool scope

  private operationForTool(sessionId: string, tool: string): WikiOperationRow {
    const operation = this.ingest
      .operations()
      .find(row => row.sessionId === sessionId)
    if (!operation) {
      throw new ForbiddenError(`This session cannot call ${tool}.`)
    }
    return operation
  }

  private assertTool(
    operationId: string,
    sessionId: string,
    tool: string,
    input: unknown
  ): WikiOperationRow {
    const operation = this.ingest.operation(operationId)
    if (!operation || operation.sessionId !== sessionId) {
      throw new ForbiddenError('This operation is out of scope.')
    }
    if (!['queued', 'running', 'awaiting_targets'].includes(operation.state)) {
      throw new ForbiddenError('This operation is no longer active.')
    }
    const phase = operation.phase
    const allowed =
      phase === 'routing'
        ? ['wiki.list', 'wiki.read_source', 'wiki.propose_targets']
        : phase === 'querying'
          ? [
              'wiki.list',
              'wiki.search',
              'wiki.get_page',
              'wiki.read_snapshot',
              'wiki.submit_answer'
            ]
          : phase === 'ingesting'
            ? [
                'wiki.list',
                'wiki.search',
                'wiki.get_page',
                'wiki.read_snapshot',
                'wiki.read_source',
                'wiki.put_page',
                'wiki.commit',
                'wiki.submit_report'
              ]
            : []
    if (!allowed.includes(tool)) {
      throw new ForbiddenError(`${tool} is not available in phase ${phase}.`)
    }
    if (
      isRecord(input) &&
      ['wiki.get_page', 'wiki.read_snapshot', 'wiki.search'].includes(tool)
    ) {
      const scope =
        operation.kind === 'query'
          ? operation.wikiIds
          : operation.currentWikiId
            ? [operation.currentWikiId]
            : []
      const requested: unknown[] =
        tool === 'wiki.search'
          ? Array.isArray(input.wikiIds)
            ? input.wikiIds
            : []
          : [input.wikiId]
      if (
        requested.some(
          wikiId => typeof wikiId !== 'string' || !scope.includes(wikiId)
        )
      ) {
        throw new ForbiddenError('The requested wiki is outside the operation.')
      }
    }
    if (
      isRecord(input) &&
      ['wiki.put_page', 'wiki.commit', 'wiki.submit_report'].includes(tool)
    ) {
      const current = operation.currentWikiId
      if (!current || input.wikiId !== current) {
        throw new ForbiddenError('This wiki is not the current ingest target.')
      }
      const target = this.ingest.target(operationId, current)
      if (tool !== 'wiki.submit_report' && target?.state !== 'running') {
        throw new ForbiddenError('The current target is not accepting writes.')
      }
    }
    return operation
  }

  private policy(
    operationId: string,
    sessionId: () => string,
    trustedKind: () => TrustedLaunchKind | undefined
  ): AgentPermissionPolicy {
    return (request, previous) => {
      let presetId: string | undefined
      try {
        presetId = this.required(operationId).presetId ?? undefined
      } catch {
        return { allow: false, reason: 'The wiki operation is unavailable.' }
      }
      const call = artifactPermissionCall(
        request,
        previous,
        presetId,
        trustedKind()
      )
      const tool = call?.operation
      if (!call || !tool?.startsWith('wiki.')) {
        return {
          allow: false,
          reason: 'Wiki policy permits only the assigned wiki operations.'
        }
      }
      if (!Value.Check(call.schema, call.input)) {
        return {
          allow: false,
          reason: `Wiki policy rejected invalid arguments for ${tool}.`
        }
      }
      try {
        this.assertTool(operationId, sessionId(), tool, call.input)
      } catch (error) {
        return { allow: false, reason: errorMessage(error) }
      }
      return { allow: true, reason: `Wiki ingest: ${tool}` }
    }
  }

  // Query helpers

  private verifiedCitations(
    operation: WikiOperationRow,
    citations: WikiSubmitAnswerInput['citations']
  ): WikiCitation[] {
    const reads = new Map(
      this.queries
        .reads(operation.id)
        .map(read => [`${read.wikiId}:${read.slug}:${read.hash}`, read])
    )
    const seen = new Set<string>()
    return citations.map(citation => {
      if (!operation.wikiIds.includes(citation.wikiId)) {
        throw new ForbiddenError('A citation is outside the query scope.')
      }
      const key = `${citation.wikiId}:${citation.slug}:${citation.hash}`
      if (!reads.has(key)) {
        throw new WikiInputError(
          `The page ${citation.wikiId}/${citation.slug} was not read at this version.`
        )
      }
      if (seen.has(key)) {
        throw new WikiInputError('The answer repeats a citation.')
      }
      seen.add(key)
      return {
        wikiId: citation.wikiId,
        slug: citation.slug,
        hash: citation.hash,
        heading: citation.heading ?? null
      }
    })
  }

  /**
   * Every wikilink must point to exactly one verified citation. A bare slug
   * with several cited wikis is ambiguous and is rejected, never guessed.
   */
  private checkAnswerLinks(
    operation: WikiOperationRow,
    body: string,
    citations: WikiCitation[]
  ): void {
    for (const link of parseWikiLinks(body)) {
      const target = link.target.trim()
      let cited: WikiCitation | undefined
      if (target.includes('/')) {
        const [wikiId, ...rest] = target.split('/')
        const slug = rest.join('/')
        cited = citations.find(
          citation => citation.wikiId === wikiId && citation.slug === slug
        )
        if (!cited || !operation.wikiIds.includes(wikiId ?? '')) {
          throw new WikiInputError(
            `The link [[${target}]] has no verified citation.`
          )
        }
      } else {
        // One page cited at two versions is still one target.
        const matches = citations.filter(
          (citation, index) =>
            citation.slug === target &&
            citations.findIndex(
              other => other.slug === target && other.wikiId === citation.wikiId
            ) === index
        )
        if (matches.length !== 1) {
          throw new WikiInputError(
            `The link [[${target}]] must match exactly one citation; use [[wikiId/slug|label]] when it is ambiguous.`
          )
        }
        cited = matches[0]
      }
      if (!cited) {
        throw new WikiInputError(`The link [[${target}]] has no citation.`)
      }
    }
  }

  private answerOf(operation: WikiOperationRow): StoredAnswer | null {
    if (
      !operation.answerText ||
      !operation.answerHash ||
      !operation.expiresAt ||
      operation.expiresAt <= this.now().toISOString()
    ) {
      return null
    }
    const citations = Array.isArray(operation.citations)
      ? operation.citations.flatMap(value =>
          isRecord(value) &&
          typeof value.wikiId === 'string' &&
          typeof value.slug === 'string' &&
          typeof value.hash === 'string'
            ? [
                {
                  wikiId: value.wikiId,
                  slug: value.slug,
                  hash: value.hash,
                  heading:
                    typeof value.heading === 'string' ? value.heading : null
                }
              ]
            : []
        )
      : []
    return {
      text: operation.answerText,
      hash: operation.answerHash,
      citations,
      expiresAt: operation.expiresAt
    }
  }

  /** Sends a stored terminal result once; retries never wake a partial answer. */
  private flushOutbox(operationId: string): void {
    const outbox = this.queries.outbox(operationId)
    if (!outbox || outbox.state !== 'pending' || !outbox.body) return
    const at = this.now()
    const session = this.registry.get(outbox.recipientSessionId)
    if (!session || session.status === 'closed') {
      this.queries.markUnavailable(
        operationId,
        'The requester chat is closed.',
        at.toISOString()
      )
      this.clearOutboxTimer(operationId)
      return
    }
    if (!this.busService) return
    try {
      const result = this.busService.send('system', {
        sessionId: outbox.recipientSessionId,
        requestId: `wiki-query:${operationId}`,
        type: 'message',
        body: outbox.body
      })
      if (result.replayed || result.message) {
        this.queries.markDelivered(operationId, at.toISOString())
        this.clearOutboxTimer(operationId)
      }
    } catch (error) {
      const created = Date.parse(outbox.createdAt)
      const final = at.getTime() - created >= WIKI_QUERY_OUTBOX_RETRY_MS
      if (final) {
        this.queries.markUnavailable(
          operationId,
          errorMessage(error),
          at.toISOString()
        )
        this.clearOutboxTimer(operationId)
        return
      }
      const delay = Math.min(
        WIKI_QUERY_OUTBOX_RETRY_MS,
        1000 * 2 ** Math.min(outbox.attempts, 6)
      )
      this.queries.retryOutbox(
        operationId,
        errorMessage(error),
        new Date(at.getTime() + delay).toISOString(),
        at.toISOString()
      )
      this.armOutbox(operationId, delay)
    }
  }

  /** Deletes the answer text and citations of queries whose save window ended. */
  purgeExpiredAnswers(): void {
    const at = this.now().toISOString()
    for (const operation of this.ingest.operations()) {
      if (
        operation.kind === 'query' &&
        operation.answerText !== null &&
        (operation.expiresAt === null || operation.expiresAt <= at)
      ) {
        this.ingest.updateOperation(operation.id, {
          answerText: null,
          citations: null
        })
      }
    }
  }

  private armPurge(operationId: string, delay: number): void {
    const timer = setTimeout(() => {
      this.purgeTimers.delete(operationId)
      this.purgeExpiredAnswers()
    }, delay + 50)
    timer.unref()
    this.purgeTimers.set(operationId, timer)
  }

  private armOutbox(operationId: string, delay: number): void {
    this.clearOutboxTimer(operationId)
    const timer = setTimeout(() => {
      this.outboxTimers.delete(operationId)
      try {
        this.flushOutbox(operationId)
      } catch {
        // The next explicit read or restart retries the durable outbox.
      }
    }, delay)
    timer.unref()
    this.outboxTimers.set(operationId, timer)
  }

  private clearOutboxTimer(operationId: string): void {
    const timer = this.outboxTimers.get(operationId)
    if (timer) clearTimeout(timer)
    this.outboxTimers.delete(operationId)
  }

  /** Queues a terminal result when a query ends without a saved answer. */
  private queueQueryResult(
    operation: WikiOperationRow,
    state: string,
    reason?: string
  ): void {
    const sessionId = requesterSessionId(operation.requester)
    if (!sessionId) return
    const at = this.now().toISOString()
    const body = JSON.stringify({
      type: 'wiki-query-result',
      operationId: operation.id,
      state,
      question: operation.question,
      error: reason ?? operation.error
    })
    this.queries.putOutbox({
      operationId: operation.id,
      recipientSessionId: sessionId,
      body,
      state: 'pending',
      attempts: 0,
      nextAttemptAt: null,
      error: null,
      createdAt: at,
      updatedAt: at,
      deliveredAt: null
    })
    this.flushOutbox(operation.id)
  }

  // Helpers

  private async defaultLaunch(): Promise<{
    presetId: string
    launch?: AgentLaunch
  } | null> {
    const template = this.templates
      .list()
      .find(item => item.roles.includes(DEFAULT_LIBRARIAN_ROLE))
    if (!template) return null
    return {
      presetId: template.presetId,
      launch: this.templates.resolve(template.id, template.revision)
    }
  }

  private async resolveChoice(choice: AgentStartChoice): Promise<{
    presetId: string
    launch?: AgentLaunch
  }> {
    if ('presetId' in choice) {
      const preset = this.registry
        .listPresets()
        .find(item => item.id === choice.presetId && item.available)
      if (!preset) {
        throw new WikiInputError('The selected agent is unavailable.')
      }
      return { presetId: preset.id }
    }
    return {
      presetId: this.templates.resolve(
        choice.templateId,
        choice.templateRevision
      ).presetId,
      launch: this.templates.resolve(choice.templateId, choice.templateRevision)
    }
  }

  private duplicate(
    operation: WikiOperationRow,
    wikiId: string
  ): WikiSourceRow | undefined {
    if (!operation.noteRef || !operation.sourceHash) return undefined
    return this.ingest.sourceByDedup(
      wikiId,
      operation.noteRef.storageId,
      operation.noteRef.noteId,
      operation.sourceHash
    )
  }

  private result(operation: WikiOperationRow): StoredResult {
    return isRecord(operation.result)
      ? {
          report:
            typeof operation.result.report === 'string'
              ? operation.result.report
              : null,
          imagesSkipped:
            typeof operation.result.imagesSkipped === 'number'
              ? operation.result.imagesSkipped
              : 0
        }
      : { report: null, imagesSkipped: 0 }
  }

  private target(
    operationId: string,
    wikiId: string,
    state: WikiOperationTargetRow['state']
  ): WikiOperationTargetRow {
    return {
      operationId,
      wikiId,
      state,
      phase: state,
      sourceId: null,
      receipt: null,
      error: null,
      updatedAt: this.now().toISOString()
    }
  }

  private required(id: string): WikiOperationRow {
    const operation = this.ingest.operation(id)
    if (!operation) throw new WikiOperationNotFoundError('Operation not found.')
    return operation
  }

  private record(id: string, kind: string, text: string): void {
    const entries = this.transcripts.get(id) ?? []
    entries.push({ at: this.now().toISOString(), kind, text })
    if (entries.length > TRANSCRIPT_LIMIT) {
      entries.splice(0, entries.length - TRANSCRIPT_LIMIT)
    }
    this.transcripts.set(id, entries)
  }

  private arm(id: string, ms: number, run: () => void): void {
    this.clearTimer(id)
    const timer = setTimeout(run, ms)
    timer.unref()
    this.timers.set(id, timer)
  }

  private clearTimer(id: string): void {
    const timer = this.timers.get(id)
    if (timer) clearTimeout(timer)
    this.timers.delete(id)
  }

  private changed(id: string, state: string): void {
    const kind = this.ingest.operation(id)?.kind
    this.bus.publish({
      type: 'wiki:operation',
      operationId: id,
      state,
      ...(kind ? { kind } : {})
    })
    this.bus.publish({ type: 'wiki:changed' })
  }

  private async view(row: WikiOperationRow): Promise<WikiOperation> {
    const wikis = await this.wiki.list().catch(() => ({ wikis: [], root: '' }))
    const names = new Map(wikis.wikis.map(wiki => [wiki.id, wiki.name]))
    const targets = this.ingest.targets(row.id)
    const expired =
      row.expiresAt !== null && row.expiresAt <= this.now().toISOString()
    const result = expired
      ? { report: null, imagesSkipped: 0 }
      : this.result(row)
    const storedAnswer = this.answerOf(row)
    // The hash outlives the purged text, so an expired answer stays visible as expired.
    const answerExpired =
      row.kind === 'query' &&
      row.answerHash !== null &&
      (row.expiresAt === null || row.expiresAt <= this.now().toISOString())
    return {
      id: row.id,
      kind: row.kind,
      state: row.state,
      phase: row.phase,
      wikiIds: row.wikiIds,
      question: row.question,
      answer: storedAnswer
        ? ({
            text: storedAnswer.text,
            hash: storedAnswer.hash,
            citations: storedAnswer.citations,
            expiresAt: storedAnswer.expiresAt
          } satisfies WikiAnswer)
        : null,
      answerExpired,
      currentWikiId: row.currentWikiId,
      note: row.noteRef
        ? {
            storageId: row.noteRef.storageId,
            noteId: row.noteRef.noteId,
            path: row.noteRef.path ?? row.sourceNotePath ?? ''
          }
        : null,
      presetId: row.presetId,
      launch: launchOf(row) ?? null,
      sessionId: row.sessionId,
      routeProposal: isRecord(row.routeProposal)
        ? {
            wikiIds: Array.isArray(row.routeProposal.wikiIds)
              ? row.routeProposal.wikiIds.filter(
                  (id): id is string => typeof id === 'string'
                )
              : [],
            newWiki: isRecord(row.routeProposal.newWiki)
              ? {
                  name:
                    typeof row.routeProposal.newWiki.name === 'string'
                      ? row.routeProposal.newWiki.name
                      : '',
                  description:
                    typeof row.routeProposal.newWiki.description === 'string'
                      ? row.routeProposal.newWiki.description
                      : '',
                  language:
                    row.routeProposal.newWiki.language === 'ru' ? 'ru' : 'en'
                }
              : null,
            reason:
              typeof row.routeProposal.reason === 'string'
                ? row.routeProposal.reason
                : ''
          }
        : null,
      targets: targets.map(target => this.targetView(target, names)),
      report: result.report,
      error: row.error,
      createdAt: row.createdAt,
      startedAt: row.startedAt,
      finishedAt: row.finishedAt,
      expiresAt: row.expiresAt
    }
  }

  private targetView(
    target: WikiOperationTargetRow,
    names: Map<string, string>
  ): WikiOperationTarget {
    return {
      wikiId: target.wikiId,
      wikiName: names.get(target.wikiId) ?? target.wikiId,
      state: target.state,
      phase: target.phase,
      sourceFile: target.receipt?.sourceFile ?? null,
      receipt: target.receipt,
      error: target.error,
      updatedAt: target.updatedAt
    }
  }
}

function requesterOf(requester: WikiRequester): unknown {
  const value: Record<string, string> = {}
  if (requester.sessionId) value.sessionId = requester.sessionId
  if (requester.deviceId) value.deviceId = requester.deviceId
  return Object.keys(value).length ? value : null
}

function requesterSessionId(requester: unknown): string | null {
  return isRecord(requester) && typeof requester.sessionId === 'string'
    ? requester.sessionId
    : null
}

function answerColumns(answer: StoredAnswer): {
  answerText: string
  answerHash: string
  citations: WikiCitation[]
} {
  return {
    answerText: answer.text,
    answerHash: answer.hash,
    citations: answer.citations
  }
}

function queryAnswerBody(
  operation: WikiOperationRow,
  answer: StoredAnswer
): string {
  return JSON.stringify({
    type: 'wiki-query-answer',
    operationId: operation.id,
    question: operation.question,
    answer: {
      text: answer.text,
      hash: answer.hash,
      citations: answer.citations,
      expiresAt: answer.expiresAt
    }
  })
}

/** The snapshot carries answer provenance in its frontmatter (ADR 0152). */
function answerSourceText(
  source: {
    queryId: string
    answerHash: string
    question: string
    citations: WikiCitation[]
  },
  body: string
): string {
  const frontmatter = stringify(
    {
      githuman_query_answer: {
        operationId: source.queryId,
        answerHash: source.answerHash,
        question: source.question,
        citations: source.citations
      }
    },
    { lineWidth: 0 }
  )
  return `---\n${frontmatter}---\n${body}`
}

function assetId(href: string): string | null {
  const match =
    /\/api\/notes\/assets\/([a-f0-9]{64}\.[a-z0-9]+)(?:[?#]|$)/.exec(href) ??
    /^assets\/([a-f0-9]{64}\.[a-z0-9]+)(?:[?#]|$)/.exec(href)
  return match?.[1] ?? null
}

function launchOf(row: WikiOperationRow): AgentLaunch | undefined {
  const value = row.launch
  if (
    !isRecord(value) ||
    typeof value.templateId !== 'string' ||
    typeof value.templateRevision !== 'number' ||
    typeof value.presetId !== 'string' ||
    typeof value.modelId !== 'string' ||
    !(value.level === null || typeof value.level === 'string')
  ) {
    return undefined
  }
  return {
    templateId: value.templateId,
    templateRevision: value.templateRevision,
    presetId: value.presetId,
    modelId: value.modelId,
    level: value.level
  }
}
