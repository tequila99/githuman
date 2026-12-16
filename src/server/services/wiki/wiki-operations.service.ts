import {
  isTerminalOperationState,
  isActiveIngest
} from '../../../shared/wiki/operation-state.ts'
import { randomUUID } from 'node:crypto'
import type { ContentBlock } from '@agentclientprotocol/sdk'
import { Value } from '@sinclair/typebox/value'
import { stringify } from 'yaml'
import type { DatabaseSync } from 'node:sqlite'
import type { EventBus } from '../../event-bus.ts'
import { canonicalJson } from '../../../shared/utils/canonical-json.ts'
import { sha256Hex } from '../../utils/hash.ts'
import { isSqliteUniqueError } from '../../db/sqlite-error.ts'
import { WikiLintRepository } from '../../repositories/wiki-lint.repo.ts'
import {
  lintWorkOf,
  withLintWork,
  type WikiLintWork
} from './wiki-lint-work.ts'
import {
  WikiIngestRepository,
  type WikiOperationRow,
  type WikiOperationTargetRow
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
  answerIngestPrompt,
  lintPrompt
} from './wiki-prompts.ts'
import { WikiQueryRepository } from '../../repositories/wiki-query.repo.ts'
import type { BusService } from '../bus.service.ts'
import { BUS_MAX_BODY_BYTES } from '../../../shared/bus/constants.ts'
import { DEFAULT_LIBRARIAN_ROLE } from '../../../shared/agent-templates/constants.ts'
import type {
  AgentLaunch,
  AgentModelLaunch,
  AgentStartChoice
} from '../../../shared/agent-templates/types.ts'
import { NoteExistsError } from '../../errors/notes.ts'
import { ArtifactToolSchemas } from '../../../shared/artifact-tools/schemas.ts'
import {
  WIKI_ANSWER_MAX_BYTES,
  WIKI_ANSWER_TTL_MS,
  WIKI_CHOICE_WAIT_MS,
  WIKI_FOLDER_INGEST_MAX,
  WIKI_IMAGE_MAX_BYTES,
  WIKI_IMAGES_TOTAL_MAX_BYTES,
  WIKI_INBOX_FOLDER,
  WIKI_INGEST_TIMEOUT_MS,
  WIKI_MAX_IMAGES,
  WIKI_QUERY_OUTBOX_RETRY_MS,
  WIKI_QUERY_TIMEOUT_MS,
  WIKI_REPORT_TTL_MS,
  WIKI_RESULT_REPORT_MAX,
  WIKI_ROUTE_TIMEOUT_MS,
  WIKI_SOURCE_TITLE_MAX,
  WIKI_TARGETS_WAIT_MS
} from '../../../shared/wiki/constants.ts'
import { noteReferences } from '../../../shared/notes/references.ts'
import { noteAssetFormat } from '../../../shared/notes/asset-formats.ts'
import { isSystemSlug, isValidSlug } from '../../../shared/wiki/slug.ts'
import { parseWikiLinks } from '../../../shared/wiki/links.ts'
import {
  WIKI_LINT_MAX_EDITS,
  WIKI_LINT_REPORT_MAX_BYTES,
  WIKI_LINT_TIMEOUT_MS
} from '../../../shared/wiki/constants.ts'
import {
  planMerge,
  WikiMergeError,
  type WikiMergePage
} from '../../../shared/wiki/merge.ts'
import {
  applyStructuralEdit,
  WikiStructuralEditError
} from '../../../shared/wiki/structural-edit.ts'
import type {
  StartWikiIngestInput,
  ScanWikiIngestInput,
  WikiIngestScan,
  WikiAnswer,
  WikiCitation,
  StartWikiLintInput,
  WikiIngestReceipt,
  WikiLintEdit,
  WikiOperation,
  WikiPage,
  WikiOperationTarget,
  WikiSaveAnswerInput,
  WikiSubmitAnswerInput,
  WikiToolCommitInput,
  WikiToolEditPageInput,
  WikiToolIngestInput,
  WikiToolLintFindingsInput,
  WikiToolMergePagesInput,
  WikiToolPutPageInput,
  WikiToolQueryInput,
  WikiToolReadSourceInput,
  WikiToolSubmitReportInput
} from '../../../shared/wiki/types.ts'
import { skippedReceipt } from './wiki-sources.service.ts'
import { isRecord } from '../../../shared/utils/guards.ts'
import { errorMessage } from '../../../shared/utils/error-message.ts'

// Phase of a lint librarian. The tool allow-list of the phase is in assertTool.
const LINT_PHASE = 'linting'
// A lint librarian that ends with an unpublished package gets one more turn.
const LINT_CONTINUE_PROMPT =
  'Your turn ended before wiki.commit, so the staged edits are not published. Call wiki.commit { operationId, wikiId } now, then wiki.submit_report. Do not stage the same page again.'
// Default page size of wiki.lint_findings.
const LINT_FINDINGS_PAGE = 50
// One transcript keeps only the tail of the librarian history.
const TRANSCRIPT_LIMIT = 200
// A finished operation closes its session when the turn ends.
const PROMPT_TEXT_LIMIT = 200
// One nudge keeps a normal end_turn from failing an unfinished ingest.
const INGEST_CONTINUE_PROMPT =
  'Your turn ended before wiki.commit, so the package is not published. Continue the ingest: finish the prepared pages, call wiki.commit, then wiki.submit_report. Do not repeat work that is already complete.'

interface TranscriptEntry {
  at: string
  kind: string
  text: string
}

interface StoredResult {
  report: string | null
  imagesSkipped: number
  lint: WikiLintWork | null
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

/** Preset and optional model of a librarian session. */
interface LibrarianLaunch {
  presetId: string
  launch?: AgentModelLaunch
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
  private readonly lint: WikiLintRepository
  private readonly queries: WikiQueryRepository
  private readonly busService: BusService | undefined
  private readonly now: () => Date
  private readonly timers = new Map<string, NodeJS.Timeout>()
  private readonly outboxTimers = new Map<string, NodeJS.Timeout>()
  private readonly purgeTimers = new Map<string, NodeJS.Timeout>()
  private readonly starts = new Map<
    string,
    { digest: string; result: Promise<WikiOperation> }
  >()
  private readonly queuedTargets = new Set<string>()
  private readonly targetDone = new Map<string, () => void>()
  private readonly promptKeys = new Map<string, string>()
  private readonly imageBlocks = new Map<string, ContentBlock[]>()
  private readonly imagesSkipped = new Map<string, number>()
  private readonly transcripts = new Map<string, TranscriptEntry[]>()
  private readonly closed = new Set<string>()
  // A continuation waits for the ready event of the ended turn.
  private readonly nudgePending = new Set<string>()
  // Each target gets one continuation at most.
  private readonly nudged = new Set<string>()

  constructor(options: WikiOperationsOptions) {
    this.wiki = options.wiki
    this.notes = options.notes
    this.registry = options.registry
    this.templates = options.templates
    this.bus = options.eventBus
    this.ingest = new WikiIngestRepository(options.db)
    this.lint = new WikiLintRepository(options.db)
    this.queries = new WikiQueryRepository(options.db)
    this.busService = options.bus
    this.now = options.now ?? (() => new Date())
  }

  /** Stops timers and librarian sessions when the server closes. */
  close(): void {
    // Release analysis reservations when this coordinator stops.
    for (const done of this.targetDone.values()) done()
    this.targetDone.clear()
    this.queuedTargets.clear()
    for (const id of this.timers.keys()) this.clearTimer(id)
    for (const timer of this.outboxTimers.values()) clearTimeout(timer)
    this.outboxTimers.clear()
    for (const timer of this.purgeTimers.values()) clearTimeout(timer)
    this.purgeTimers.clear()
    for (const operation of this.ingest.operations()) {
      this.closed.add(operation.id)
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

  /** Recover accepted packages before ending operations that lost their session. */
  async recoverIngest(): Promise<void> {
    if (!this.ingest.operations().some(isActiveIngest)) return
    const decided = new Set(
      this.ingest
        .pendingIntents()
        .filter(intent => intent.decision)
        .map(intent => intent.operationId)
    )
    await this.wiki.start()
    for (const operation of this.ingest.operations()) {
      if (!isActiveIngest(operation)) continue
      const targets = this.ingest.targets(operation.id)
      for (const target of targets) {
        if (target.state !== 'pending' && target.state !== 'running') continue
        this.ingest.putTarget({
          ...target,
          state: 'cancelled',
          phase: 'interrupted',
          updatedAt: this.now().toISOString()
        })
      }
      const recovered = decided.has(operation.id)
      const complete =
        recovered &&
        targets.length > 0 &&
        targets.every(
          target => target.state === 'committed' || target.state === 'skipped'
        )
      const blocked =
        recovered &&
        targets.some(target => target.state === 'recovery_required')
      this.finish(
        operation.id,
        complete ? 'completed' : blocked ? 'failed' : 'interrupted',
        complete ? undefined : 'The server restarted during the ingest.'
      )
    }
  }

  async list(activeOnly = false): Promise<WikiOperation[]> {
    const rows = this.ingest.operations()
    return Promise.all(
      rows
        .filter(row =>
          activeOnly ? !isTerminalOperationState(row.state) : true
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

  async scan(input: ScanWikiIngestInput): Promise<WikiIngestScan> {
    await this.wiki.get(input.wikiId)
    const notes = await this.notes.identity.folderNotes(
      input.storageId,
      input.folder
    )
    const published = this.ingest.publishedNoteIds(
      input.wikiId,
      input.storageId
    )
    const candidates = notes.filter(note => !published.has(note.noteId))
    return {
      total: notes.length,
      ingested: notes.length - candidates.length,
      candidates: candidates.slice(0, WIKI_FOLDER_INGEST_MAX),
      truncated: candidates.length > WIKI_FOLDER_INGEST_MAX
    }
  }

  /** Starts one ingest of a saved note. The note is frozen before any session starts. */
  async start(
    input: StartWikiIngestInput,
    requester: WikiRequester = {}
  ): Promise<WikiOperation> {
    const digest = sha256Hex(
      canonicalJson({
        kind: input.kind,
        note: input.note,
        ...(input.deduplication === 'note' ? { deduplication: 'note' } : {}),
        wikiIds: input.wikiIds ?? null,
        auto: Boolean(input.auto),
        launch: input.launch ?? null
      })
    )
    const pending = this.starts.get(input.requestId)
    if (pending) {
      this.assertDigest(pending.digest, digest)
      return pending.result
    }
    const result = this.startNote(input, requester, digest)
    this.starts.set(input.requestId, { digest, result })
    try {
      return await result
    } finally {
      this.starts.delete(input.requestId)
    }
  }

  private async startNote(
    input: StartWikiIngestInput,
    requester: WikiRequester,
    digest: string
  ) {
    const replayed = await this.replay(input.requestId, digest)
    if (replayed) return replayed
    if (
      input.deduplication === 'note' &&
      (input.wikiIds?.length !== 1 || !input.launch || input.auto)
    ) {
      throw new WikiInputError(
        'Note deduplication requires one wiki and an explicit librarian.'
      )
    }
    if (!input.wikiIds?.length && !input.auto) {
      throw new WikiInputError('Set wikiIds or auto=true.')
    }
    return this.createIngest(
      input.requestId,
      digest,
      input.note,
      input.wikiIds ?? [],
      input.launch,
      requester,
      input.deduplication
    )
  }

  /**
   * Starts an ingest from a chat with the model of the chat (ADR 0157).
   * Markdown of the chat becomes a new note first, so the ingest keeps the
   * provenance of an ordinary note. Without wikiIds the librarian routes.
   */
  async startFromChat(
    input: WikiToolIngestInput,
    sessionId: string
  ): Promise<WikiOperation> {
    if (Boolean(input.note) === Boolean(input.markdown)) {
      throw new WikiInputError('Set either note or markdown.')
    }
    const digest = sha256Hex(
      canonicalJson({
        kind: 'chat-ingest',
        note: input.note ?? null,
        title: input.title ?? null,
        markdown: input.markdown ?? null,
        wikiIds: input.wikiIds ?? null
      })
    )
    const replayed = await this.replay(input.requestId, digest)
    if (replayed) return replayed
    const note =
      input.note ??
      (await this.inboxNote(
        input.title ?? '',
        input.markdown ?? '',
        input.requestId
      ))
    return this.createIngest(
      input.requestId,
      digest,
      note,
      input.wikiIds ?? [],
      undefined,
      { sessionId }
    )
  }

  /**
   * Starts a full lint of one wiki (ADR 0153). The librarian runs in the wiki
   * queue after any ingest that is already waiting. One lint per wiki at a time.
   */
  async startLint(
    input: StartWikiLintInput,
    requester: WikiRequester = {}
  ): Promise<WikiOperation> {
    await this.wiki.start()
    const digest = sha256Hex(
      canonicalJson({
        kind: 'lint',
        wikiId: input.wikiId,
        launch: input.launch ?? null
      })
    )
    const replayed = await this.replay(input.requestId, digest)
    if (replayed) return replayed
    await this.wiki.get(input.wikiId)
    const running = this.ingest
      .operations()
      .some(row => isActiveLint(row) && row.wikiIds.includes(input.wikiId))
    if (running) {
      throw new WikiConflictError('A lint of this wiki is already running.')
    }
    const operation = this.newOperation({
      kind: 'lint',
      phase: 'queued',
      requestId: input.requestId,
      requestDigest: digest,
      wikiIds: [input.wikiId],
      requester: requesterOf(requester)
    })
    this.ingest.insertOperation(operation)
    this.ingest.putTargets([this.target(operation.id, input.wikiId, 'pending')])
    this.changed(operation.id, 'queued')
    return this.launch(operation.id, input.launch, requester)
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
    const replayed = await this.replay(input.requestId, digest)
    if (replayed) return replayed
    const wikiIds = input.wikiIds
      ? [...input.wikiIds]
      : (await this.wiki.list()).wikis.map(wiki => wiki.id)
    if (!wikiIds.length) throw new WikiNoWikisError()
    for (const wikiId of wikiIds) await this.wiki.get(wikiId)
    const operation = this.newOperation({
      kind: 'query',
      phase: 'querying',
      requestId: input.requestId,
      requestDigest: digest,
      wikiIds,
      question,
      requester: requesterOf(requester)
    })
    this.ingest.insertOperation(operation)
    return this.launch(operation.id, undefined, requester)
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
    const replayed = await this.replay(input.requestId, digest)
    if (replayed) return replayed
    const source = this.required(id)
    if (source.kind !== 'query') {
      throw new WikiInputError('Only a query answer can be saved.')
    }
    const answer = this.answerOf(source)
    if (!answer) throw new WikiAnswerExpiredError('The answer expired.')
    for (const wikiId of input.wikiIds) await this.wiki.get(wikiId)
    const at = this.now().toISOString()
    const operation = this.newOperation({
      kind: 'save_answer',
      phase: 'ingesting',
      requestId: input.requestId,
      requestDigest: digest,
      wikiIds: [...input.wikiIds],
      question: source.question,
      sourceKind: 'query-answer',
      sourceId: randomUUID(),
      sourceOriginId: source.id,
      sourceFile: `${at.slice(0, 10)}-answer-${answer.hash.slice(0, 12)}.md`,
      sourceText: answerSourceText(
        {
          queryId: source.id,
          answerHash: answer.hash,
          question: source.question ?? '',
          citations: answer.citations
        },
        answer.text
      ),
      sourceHash: answer.hash,
      requester: requesterOf(requester)
    })
    this.ingest.insertOperation(operation)
    this.ingest.putTargets(
      operation.wikiIds.map(wikiId =>
        this.target(operation.id, wikiId, 'pending')
      )
    )
    return this.launch(operation.id, undefined, requester)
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
    this.changed(id, 'queued')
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
    this.changed(id, 'queued')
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
      if (isTerminalOperationState(operation.state)) {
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

  /**
   * Reads structure findings for a lint librarian (ADR 0153). Pages are
   * ranges and hashes taken under the queue of the wiki, so they match the
   * edits that follow.
   */
  async lintFindings(
    input: WikiToolLintFindingsInput,
    sessionId: string
  ): Promise<unknown> {
    const operation = this.assertTool(
      input.operationId,
      sessionId,
      'wiki.lint_findings',
      input
    )
    if (operation.kind !== 'lint' || input.wikiId !== operation.currentWikiId) {
      throw new ForbiddenError('This wiki is not the wiki under lint.')
    }
    const all = await this.wiki.lintReport(input.wikiId)
    const offset = input.offset ?? 0
    const limit = input.limit ?? LINT_FINDINGS_PAGE
    const findings = all.slice(offset, offset + limit)
    return {
      total: all.length,
      offset,
      nextOffset:
        offset + findings.length < all.length ? offset + findings.length : null,
      findings
    }
  }

  /**
   * Stages structural edits of one existing page as an ordinary draft, so the
   * writer keeps its hash checks and recovery. Prose and new pages stay out of
   * reach: the edit engine changes a link token or appends See Also links.
   */
  async editPage(
    input: WikiToolEditPageInput,
    sessionId: string
  ): Promise<unknown> {
    const operation = this.assertTool(
      input.operationId,
      sessionId,
      'wiki.edit_page',
      input
    )
    if (operation.kind !== 'lint' || input.wikiId !== operation.currentWikiId) {
      throw new ForbiddenError('This wiki is not the wiki under lint.')
    }
    if (this.ingest.draft(input.operationId, input.wikiId, input.slug)) {
      throw new WikiConflictError(
        'This page is already edited in this lint. Send all its edits in one call.'
      )
    }
    const page = await this.wiki.page(input.wikiId, input.slug)
    if (page.system || !page.valid || !page.type) {
      throw new WikiInputError('Only a valid ordinary page can be edited.')
    }
    if (input.baseHash !== page.hash) {
      throw new WikiConflictError('The page changed. Read it again.')
    }
    const existing = await this.wiki.existingSlugs(input.wikiId)
    // Link edits go from the end so earlier ranges stay valid. See Also goes last.
    const links = input.edits
      .filter(edit => edit.kind === 'replace_link')
      .sort((a, b) => b.start - a.start)
    const seeAlso = input.edits.filter(edit => edit.kind === 'add_see_also')
    if (seeAlso.length > 1) {
      throw new WikiInputError('Send one add_see_also edit per page.')
    }
    for (let i = 1; i < links.length; i++) {
      if (links[i - 1].start < links[i].end) {
        throw new WikiInputError('Link ranges overlap.')
      }
    }
    const recorded = this.lintEditCount(input.operationId, input.wikiId)
    if (recorded + input.edits.length > WIKI_LINT_MAX_EDITS) {
      throw new WikiInputError(
        `A lint records at most ${WIKI_LINT_MAX_EDITS} edits. Commit this package and run another lint.`
      )
    }
    let body = page.body
    const edits: WikiLintEdit[] = []
    try {
      for (const edit of [...links, ...seeAlso]) {
        body = applyStructuralEdit(body, edit, input.slug, existing)
        edits.push(
          edit.kind === 'replace_link'
            ? {
                kind: 'link_replaced',
                slug: input.slug,
                detail: `${edit.expected} -> ${edit.replacement}`
              }
            : {
                kind: 'see_also_added',
                slug: input.slug,
                detail: edit.targets.join(', ')
              }
        )
      }
    } catch (error) {
      if (error instanceof WikiStructuralEditError) {
        throw new WikiInputError(error.message)
      }
      throw error
    }
    this.ingest.putDraft({
      operationId: input.operationId,
      wikiId: input.wikiId,
      slug: input.slug,
      baseHash: page.hash,
      isNew: false,
      payload: {
        title: page.title,
        type: page.type,
        tags: page.tags,
        sources: page.sources.map(source => source.ref),
        body,
        lint: { edits }
      }
    })
    this.record(input.operationId, 'edit', input.slug)
    return { slug: input.slug, edits: input.edits.length, baseHash: page.hash }
  }

  /**
   * Stages one merge of small pages (ADR 0153). Nothing is deleted now: the
   * target gets the merged text and each moved page gets a removal marker.
   * The package keeps one merge. Only pages that the check flagged as merge
   * candidates may move, and the planner refuses a lossy merge.
   */
  async mergePages(
    input: WikiToolMergePagesInput,
    sessionId: string
  ): Promise<unknown> {
    const operation = this.assertTool(
      input.operationId,
      sessionId,
      'wiki.merge_pages',
      input
    )
    if (operation.kind !== 'lint' || input.wikiId !== operation.currentWikiId) {
      throw new ForbiddenError('This wiki is not the wiki under lint.')
    }
    const drafts = this.ingest.drafts(input.operationId, input.wikiId)
    if (drafts.some(draft => draft.payload.lint?.merge)) {
      throw new WikiConflictError('This lint already stages a merge.')
    }
    const slugs = [input.target.slug, ...input.from.map(item => item.slug)]
    if (drafts.some(draft => slugs.includes(draft.slug))) {
      throw new WikiConflictError(
        'A page of the merge is already edited in this lint.'
      )
    }
    const report = await this.wiki.lintReport(input.wikiId)
    const candidates = new Set(
      report
        .filter(item => item.code === 'merge_candidate' && item.slug)
        .map(item => item.slug)
    )
    for (const item of input.from) {
      if (!candidates.has(item.slug)) {
        throw new WikiInputError(
          `The page ${item.slug} is not a merge candidate of the structure check.`
        )
      }
    }
    const read = async (slug: string, baseHash: string) => {
      const page = await this.wiki.page(input.wikiId, slug)
      if (page.system || !page.valid || !page.type) {
        throw new WikiInputError(`${slug} is not a valid ordinary page.`)
      }
      if (page.hash !== baseHash) {
        throw new WikiConflictError(`The page ${slug} changed. Read it again.`)
      }
      return page
    }
    const target = await read(input.target.slug, input.target.baseHash)
    const from: WikiPage[] = []
    for (const item of input.from) {
      from.push(await read(item.slug, item.baseHash))
    }
    // Drafts of other pages count: their edited body is what the merge sees.
    const draftBodies = new Map(
      drafts.map(draft => [draft.slug, draft.payload.body])
    )
    const others: { slug: string; body: string }[] = []
    let cursor: string | undefined
    do {
      const listed = await this.wiki.pages(input.wikiId, undefined, cursor)
      for (const row of listed.pages) {
        if (row.system || !row.valid || slugs.includes(row.slug)) continue
        const body =
          draftBodies.get(row.slug) ??
          (await this.wiki.page(input.wikiId, row.slug)).body
        others.push({ slug: row.slug, body })
      }
      cursor = listed.nextCursor ?? undefined
    } while (cursor)
    let plan
    try {
      plan = planMerge({
        target: toMergePage(target),
        from: from.map(toMergePage),
        others
      })
    } catch (error) {
      if (error instanceof WikiMergeError) {
        throw new WikiInputError(error.message)
      }
      throw error
    }
    const recorded = this.lintEditCount(input.operationId, input.wikiId)
    if (recorded + 1 + plan.rewrites.size > WIKI_LINT_MAX_EDITS) {
      throw new WikiInputError(
        `A lint records at most ${WIKI_LINT_MAX_EDITS} edits. Merge in a later lint.`
      )
    }
    this.ingest.transaction(() => {
      this.ingest.putDraft({
        operationId: input.operationId,
        wikiId: input.wikiId,
        slug: target.slug,
        baseHash: target.hash,
        isNew: false,
        payload: {
          ...plan.merged,
          lint: {
            merge: { from: from.map(page => page.slug) },
            edits: [
              {
                kind: 'pages_merged',
                slug: target.slug,
                detail: `Merged ${from.map(page => page.slug).join(', ')}.`
              }
            ]
          }
        }
      })
      for (const page of from) {
        this.ingest.putDraft({
          operationId: input.operationId,
          wikiId: input.wikiId,
          slug: page.slug,
          baseHash: page.hash,
          isNew: false,
          payload: {
            ...toMergePage(page),
            lint: { edits: [], mergedInto: target.slug }
          }
        })
      }
    })
    this.record(input.operationId, 'merge', target.slug)
    return {
      into: target.slug,
      from: from.map(page => page.slug),
      rewrittenLinks: plan.rewrittenLinks,
      pagesRewritten: [...plan.rewrites.keys()]
    }
  }

  private lintEditCount(operationId: string, wikiId: string): number {
    return this.ingest
      .drafts(operationId, wikiId)
      .reduce((sum, draft) => sum + (draft.payload.lint?.edits.length ?? 0), 0)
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
    if (operation.kind === 'lint') {
      const lintReceipt = await this.wiki.publishLint(
        input.operationId,
        input.wikiId
      )
      this.record(operation.id, 'commit', input.wikiId)
      await this.afterLintPublish(operation.id, input.wikiId)
      return lintReceipt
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
      result: this.storedJson({ ...result, report: input.report })
    })
    // A lint report gets its model part as soon as the model sends it.
    if (this.required(input.operationId).kind === 'lint') {
      this.storeLintReport(input.operationId)
    }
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

  // Lint lifecycle (ADR 0153)

  /** Fixes the level 1 baseline and the manifest under the queue of the wiki. */
  private async freezeLint(id: string, wikiId: string): Promise<void> {
    const pre = await this.wiki.lintReport(wikiId)
    const evaluatedManifest = await this.wiki.manifest(wikiId)
    const operation = this.required(id)
    this.ingest.updateOperation(id, {
      result: withLintWork(operation.result, {
        analysisStartedAt: this.now().toISOString(),
        evaluatedManifest,
        preFindings: pre.map(
          ({ baseHash: _hash, ranges: _ranges, ...finding }) => finding
        )
      })
    })
  }

  /**
   * The turn of a lint librarian ended. A published or empty package ends the
   * operation. A staged package gets one reminder, then the lint fails.
   */
  private lintStopped(
    operation: WikiOperationRow,
    reason: string | undefined,
    stopReason: string | undefined
  ): void {
    const id = operation.id
    const wikiId = operation.currentWikiId
    const target = wikiId ? this.ingest.target(id, wikiId) : undefined
    if (target?.state === 'committed' || target?.state === 'skipped') {
      void this.advance(id)
      return
    }
    const staged = wikiId ? this.ingest.drafts(id, wikiId).length : 0
    if (reason === undefined && staged === 0 && wikiId) {
      // Nothing to publish is a valid lint: record it and finish.
      void this.wiki
        .publishLint(id, wikiId)
        .then(() => this.afterLintPublish(id, wikiId))
        .then(() => this.advance(id))
        .catch(error => this.failInternal(id, errorMessage(error)))
      return
    }
    const key = this.nudgeKey(operation)
    if (
      reason === undefined &&
      stopReason === 'end_turn' &&
      key !== null &&
      !this.nudged.has(key)
    ) {
      this.nudged.add(key)
      this.nudgePending.add(id)
      return
    }
    void this.advance(id)
  }

  /** Runs the final level 1 check and stores the permanent report. */
  private async afterLintPublish(id: string, wikiId: string): Promise<void> {
    const operation = this.required(id)
    const work = lintWorkOf(operation.result)
    if (!work?.receipt) return
    const check = await this.wiki.check(wikiId)
    const finalManifest = await this.wiki.manifest(wikiId)
    this.ingest.updateOperation(id, {
      result: withLintWork(operation.result, {
        ...work,
        post: check.findings,
        finalManifest
      })
    })
    this.storeLintReport(id, check.fixedPages, check.indexRebuilt)
    this.changed(id, 'running')
  }

  /**
   * Writes the last report of the wiki from the stored work. Calls repeat, for
   * the commit, the model report and the end, and each call gives one report.
   */
  private storeLintReport(
    id: string,
    fixedPages: string[] = [],
    indexRebuilt = false
  ): void {
    const operation = this.ingest.operation(id)
    const work = lintWorkOf(operation?.result)
    const wikiId = operation?.wikiIds[0]
    if (!operation || !work?.receipt || !wikiId) return
    const previous = this.lint.report(wikiId)
    const sameRun = previous?.operationId === id
    const post = work.post ?? work.preFindings
    const receipt = work.receipt
    const committed =
      receipt.pagesUpdated.length > 0 || receipt.pagesDeleted.length > 0
    const edits: WikiLintEdit[] = sameRun
      ? (previous?.edits ?? [])
      : [
          ...receipt.edits,
          ...fixedPages.map(slug => ({
            kind: 'title_restored' as const,
            slug,
            detail: 'The title was restored from the first heading.'
          })),
          ...(indexRebuilt
            ? [
                {
                  kind: 'index_rebuilt' as const,
                  slug: 'index',
                  detail: 'The index was rebuilt.'
                }
              ]
            : [])
        ]
    const text = this.result(operation).report
    this.lint.putReport({
      wikiId,
      kind: 'semantic',
      operationId: id,
      analysisStartedAt: work.analysisStartedAt,
      createdAt: this.now().toISOString(),
      evaluatedManifest: work.evaluatedManifest,
      committedManifest: committed
        ? (work.finalManifest ?? receipt.manifest)
        : null,
      preFindings: work.preFindings,
      postFindings: post,
      edits,
      semanticStatus: text ? 'complete' : 'incomplete',
      semanticText: text ? text.slice(0, WIKI_LINT_REPORT_MAX_BYTES) : null
    })
  }

  /** A restart ends every lint. A package that was published first is kept. */
  async recoverLint(): Promise<void> {
    if (!this.ingest.operations().some(isActiveLint)) return
    await this.wiki.start()
    for (const operation of this.ingest.operations()) {
      if (!isActiveLint(operation)) continue
      const wikiId = operation.wikiIds[0]
      const work = lintWorkOf(operation.result)
      const target = wikiId
        ? this.ingest.target(operation.id, wikiId)
        : undefined
      if (wikiId && work?.receipt && target?.state === 'committed') {
        try {
          await this.afterLintPublish(operation.id, wikiId)
        } catch {
          // The server report stays from the commit; the final check can fail.
        }
        this.finish(operation.id, 'completed')
      } else if (target?.state === 'recovery_required') {
        this.finish(
          operation.id,
          'failed',
          target.error ?? 'The wiki needs repair after the lint.'
        )
      } else {
        this.finish(
          operation.id,
          'interrupted',
          'The server restarted during the lint.'
        )
      }
    }
  }

  private async begin(id: string, deviceId?: string): Promise<void> {
    const operation = this.required(id)
    try {
      const startingSession =
        operation.phase === 'routing' || operation.kind === 'query'
      this.ingest.updateOperation(id, {
        state: startingSession ? 'running' : 'queued',
        startedAt: operation.startedAt ?? this.now().toISOString(),
        error: null
      })
      if (startingSession) this.changed(id, 'running')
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
      operation.kind === 'lint' ? 'Wiki lint' : 'Wiki ingest',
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
        if (event.status === 'ready') {
          if (!this.flushNudge(operation.id)) this.flush(operation.id)
        }
        if (event.status === 'closed' && !this.closed.has(operation.id)) {
          this.stopped(operation.id, event.error)
        }
      } else if (event.type === 'stop') {
        this.stopped(operation.id, undefined, event.stopReason)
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
              operation.kind === 'lint'
                ? lintPrompt(operation, item)
                : operation.kind === 'save_answer'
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
      if (this.skipDuplicate(operation, next)) continue
      // The session moves to the next wiki, so the finished wikis release their queues.
      // A held queue here can deadlock two operations with opposite target order.
      for (const done of targets) {
        if (done.wikiId !== next.wikiId) this.settleTarget(id, done.wikiId)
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
    void this.wiki
      .scheduleOperation(wikiId, async () => {
        const operation = this.ingest.operation(operationId)
        const target = this.ingest.target(operationId, wikiId)
        if (
          !operation ||
          this.closed.has(operationId) ||
          isTerminalOperationState(operation.state) ||
          !target ||
          target.state !== 'pending'
        ) {
          this.queuedTargets.delete(key)
          return false
        }
        // A queued operation can see a source that an earlier operation committed.
        if (this.skipDuplicate(operation, target)) {
          this.settleTarget(operationId, wikiId)
          return true
        }
        const lint = operation.kind === 'lint'
        const phase = lint ? LINT_PHASE : 'ingesting'
        if (lint) {
          // The baseline is fixed under the queue, before the librarian reads it.
          try {
            await this.freezeLint(operationId, wikiId)
          } catch (error) {
            this.queuedTargets.delete(key)
            this.failInternal(operationId, errorMessage(error))
            return false
          }
        }
        this.ingest.putTarget({
          ...target,
          state: 'running',
          phase,
          updatedAt: this.now().toISOString()
        })
        this.ingest.updateOperation(operationId, {
          state: 'running',
          phase,
          currentWikiId: wikiId
        })
        this.promptKeys.delete(operationId)
        this.arm(
          operationId,
          lint ? WIKI_LINT_TIMEOUT_MS : WIKI_INGEST_TIMEOUT_MS,
          () =>
            this.failTargetInternal(
              operationId,
              wikiId,
              lint ? 'Lint timed out.' : 'Ingest timed out.'
            )
        )
        this.changed(operationId, 'running')
        if (!operation.sessionId || !this.registry.get(operation.sessionId)) {
          this.startSession(this.required(operationId), deviceId)
        } else {
          this.flush(operationId)
        }
        if (this.queuedTargets.has(key)) {
          await new Promise<void>(resolve => {
            this.targetDone.set(key, resolve)
          })
        }
        return false
      })
      .then(advance =>
        advance ? this.advance(operationId, deviceId) : undefined
      )
      .catch(error =>
        this.failTargetInternal(operationId, wikiId, errorMessage(error))
      )
  }

  private settleTarget(operationId: string, wikiId: string): void {
    const key = `${operationId}:${wikiId}`
    this.queuedTargets.delete(key)
    this.targetDone.get(key)?.()
    this.targetDone.delete(key)
  }

  private stopped(
    id: string,
    reason: string | undefined,
    stopReason?: string
  ): void {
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
    if (operation.kind === 'lint') {
      this.lintStopped(operation, reason, stopReason)
      return
    }
    if (operation.phase !== 'ingesting') {
      this.failInternal(id, reason ?? 'The librarian stopped during routing.')
      return
    }
    const key = this.nudgeKey(operation)
    if (
      reason === undefined &&
      stopReason === 'end_turn' &&
      key !== null &&
      !this.nudged.has(key)
    ) {
      this.nudged.add(key)
      this.nudgePending.add(id)
      return
    }
    void this.advance(id)
  }

  /** Returns true when the ready event belongs to a pending continuation. */
  private flushNudge(id: string): boolean {
    if (!this.nudgePending.delete(id)) return false
    const operation = this.ingest.operation(id)
    const session = operation?.sessionId
      ? this.registry.get(operation.sessionId)
      : undefined
    if (
      !operation ||
      operation.state !== 'running' ||
      !session ||
      session.status !== 'ready'
    ) {
      void this.advance(id)
      return true
    }
    try {
      this.send(
        operation,
        session,
        operation.kind === 'lint'
          ? LINT_CONTINUE_PROMPT
          : INGEST_CONTINUE_PROMPT
      )
    } catch (error) {
      this.failInternal(id, errorMessage(error))
    }
    return true
  }

  /** The current target key, or null when a continuation makes no sense. */
  private nudgeKey(operation: WikiOperationRow): string | null {
    if (
      (operation.kind !== 'ingest' &&
        operation.kind !== 'save_answer' &&
        operation.kind !== 'lint') ||
      !operation.currentWikiId
    ) {
      return null
    }
    const target = this.ingest.target(operation.id, operation.currentWikiId)
    if (target?.state !== 'running') return null
    return `${operation.id}:${operation.currentWikiId}`
  }

  private committed(
    id: string,
    wikiId: string,
    receipt: WikiIngestReceipt
  ): void {
    this.putReceipt(id, wikiId, receipt)
    if (this.required(id).state === 'running') this.changed(id, 'running')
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
    // The wiki queue stays held until the session closes or the operation moves to its next target.
    // Otherwise the next operation of this wiki opens a second librarian session.
    // Let the active turn submit its report and final usage before closing it.
    const operation = this.required(id)
    const session = operation.sessionId
      ? this.registry.get(operation.sessionId)
      : undefined
    if (session?.status !== 'busy') void this.advance(id)
  }

  private failTargetInternal(id: string, wikiId: string, reason: string): void {
    const target = this.ingest.target(id, wikiId)
    if (target && (target.state === 'pending' || target.state === 'running')) {
      this.ingest.putTarget({
        ...target,
        state: 'failed',
        phase: 'failed',
        error: reason,
        updatedAt: this.now().toISOString()
      })
    }
    this.finish(id, 'failed', reason)
    this.settleTarget(id, wikiId)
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
    if (isTerminalOperationState(operation.state)) {
      return
    }
    // A published package still needs its active turn's report and usage.
    if (
      operation.currentWikiId &&
      this.ingest.target(id, operation.currentWikiId)?.state === 'committed' &&
      operation.sessionId &&
      this.registry.get(operation.sessionId)?.status === 'busy'
    ) {
      return
    }
    if (
      this.ingest
        .pendingIntents()
        .some(intent => intent.operationId === id && intent.decision)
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
    this.nudgePending.delete(id)
    for (const key of this.nudged) {
      if (key.startsWith(`${id}:`)) this.nudged.delete(key)
    }
    const now = this.now()
    const at = now.toISOString()
    const targets = this.ingest.targets(id)
    const committed = targets.filter(target =>
      ['committed', 'skipped'].includes(target.state)
    ).length
    const finalState = state === 'failed' && committed > 0 ? 'completed' : state
    const result = this.result(operation)
    this.ingest.transaction(() => {
      this.ingest.updateOperation(id, {
        state: finalState,
        phase: finalState,
        currentWikiId: null,
        result: this.storedJson({
          ...result,
          imagesSkipped: this.imagesSkipped.get(id) ?? result.imagesSkipped
        }),
        finishedAt: at,
        expiresAt: new Date(now.getTime() + WIKI_REPORT_TTL_MS).toISOString(),
        ...(reason ? { error: reason } : {})
      })
      for (const target of targets) {
        if (target.state === 'pending' || target.state === 'running') {
          this.ingest.putTarget({
            ...target,
            state: 'cancelled',
            phase: finalState,
            updatedAt: at
          })
        }
      }
      if (operation.kind === 'lint' && finalState === 'completed') {
        this.storeLintReport(id)
      }
    })
    this.clearTimer(id)
    this.closed.add(id)
    // The session closes first, so the next queued operation finds a free librarian slot.
    if (operation.sessionId) this.registry.close(operation.sessionId)
    for (const target of targets) this.settleTarget(id, target.wikiId)
    this.changed(id, finalState)
    if (operation.kind === 'query') {
      this.queueQueryResult(operation, finalState, reason)
    } else {
      this.queueOperationResult(id)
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
          : phase === LINT_PHASE
            ? [
                'wiki.list',
                'wiki.search',
                'wiki.get_page',
                'wiki.read_snapshot',
                'wiki.lint_findings',
                'wiki.edit_page',
                'wiki.merge_pages',
                'wiki.commit',
                'wiki.submit_report'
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
      [
        'wiki.put_page',
        'wiki.edit_page',
        'wiki.merge_pages',
        'wiki.commit'
      ].includes(tool)
    ) {
      const current = operation.currentWikiId
      if (!current || input.wikiId !== current) {
        throw new ForbiddenError('This wiki is not the current ingest target.')
      }
      const target = this.ingest.target(operationId, current)
      if (target?.state !== 'running') {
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
    this.queueResult(
      operation,
      JSON.stringify({
        type: 'wiki-query-result',
        operationId: operation.id,
        state,
        question: operation.question,
        error: reason ?? operation.error
      })
    )
  }

  /** Tells the requesting chat how its ingest or lint ended (ADR 0157). */
  private queueOperationResult(id: string): void {
    const operation = this.ingest.operation(id)
    if (!operation) return
    const report = this.result(operation).report
    this.queueResult(
      operation,
      JSON.stringify({
        type: 'wiki-operation-result',
        operationId: operation.id,
        kind: operation.kind,
        state: operation.state,
        note: operation.noteRef?.path ?? null,
        targets: this.ingest.targets(id).map(target => ({
          wikiId: target.wikiId,
          state: target.state,
          pagesCreated: target.receipt?.pagesCreated ?? [],
          pagesUpdated: target.receipt?.pagesUpdated ?? [],
          error: target.error
        })),
        report:
          report &&
          Array.from(report).slice(0, WIKI_RESULT_REPORT_MAX).join(''),
        error: operation.error
      })
    )
  }

  /** Stores one durable result for the requesting chat, then sends it. */
  private queueResult(operation: WikiOperationRow, body: string): void {
    const sessionId = requesterSessionId(operation.requester)
    if (!sessionId) return
    const at = this.now().toISOString()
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

  /** The operation of a repeated requestId, or null for a new request. */
  private async replay(
    requestId: string,
    digest: string
  ): Promise<WikiOperation | null> {
    const existing = this.ingest.operationByRequest(requestId)
    if (!existing) return null
    this.assertDigest(existing.requestDigest, digest)
    return this.view(existing)
  }

  private assertDigest(saved: string, digest: string) {
    if (saved !== digest) {
      throw new WikiConflictError(
        'This requestId was used with other parameters.'
      )
    }
  }

  private async createIngest(
    requestId: string,
    digest: string,
    ref: { storageId: string; noteId: string },
    wikiIds: string[],
    choice: AgentStartChoice | undefined,
    requester: WikiRequester,
    deduplication: WikiOperationRow['deduplication'] = 'content'
  ): Promise<WikiOperation> {
    // An unavailable librarian is rejected before the operation row exists.
    const launch = choice ? await this.resolveChoice(choice) : null
    if (!this.notes.identity.catalog.storageId) {
      throw new WikiInputError('Notes storage is unavailable.')
    }
    const note = await this.notes.identity.readId(ref.noteId, ref.storageId)
    const frozen = {
      storageId: note.storageId ?? ref.storageId,
      id: note.id ?? ref.noteId,
      path: note.path,
      text: note.text
    }
    for (const id of wikiIds) await this.wiki.get(id)
    const staged = wikiIds.length
      ? await this.wiki.freezeSource(wikiIds[0], frozen)
      : await this.wiki.freezeRoutingSource(frozen)
    const operation = this.newOperation({
      kind: 'ingest',
      phase: wikiIds.length ? 'queued' : 'routing',
      deduplication,
      presetId: launch?.presetId ?? null,
      launch: launch?.launch ?? null,
      requestId,
      requestDigest: digest,
      wikiIds,
      noteRef: {
        storageId: frozen.storageId,
        noteId: frozen.id,
        path: note.path
      },
      sourceId: staged.id,
      sourceFile: staged.file,
      sourceText: staged.text,
      sourceHash: staged.hash,
      sourceNotePath: note.path,
      requester: requesterOf(requester)
    })
    try {
      const existing = this.ingest.transaction(() => {
        const previous = this.ingest.operationByRequest(requestId)
        if (previous) return previous
        this.ingest.insertOperation(operation)
        this.ingest.putTargets(
          wikiIds.map(wikiId => this.target(operation.id, wikiId, 'pending'))
        )
        return null
      })
      if (existing) {
        this.assertDigest(existing.requestDigest, digest)
        return this.view(existing)
      }
    } catch (error) {
      if (!isSqliteUniqueError(error)) throw error
      const replayed = await this.replay(requestId, digest)
      if (replayed) return replayed
      throw error
    }
    this.changed(operation.id, 'queued')
    if (launch) {
      void this.begin(operation.id, requester.deviceId)
      return this.get(operation.id)
    }
    return this.launch(operation.id, undefined, requester)
  }

  /** Saves chat Markdown as a new note, the ordinary source of an ingest. */
  private async inboxNote(
    title: string,
    markdown: string,
    requestId: string
  ): Promise<{ storageId: string; noteId: string }> {
    const name = noteName(title)
    const prefix = `${WIKI_INBOX_FOLDER}/${this.now().toISOString().slice(0, 10)} ${name}`
    const text = /^#\s/.test(markdown.trimStart())
      ? markdown
      : `# ${title.trim() || name}\n\n${markdown}`
    let note
    try {
      note = await this.notes.save(`${prefix}.md`, text)
    } catch (error) {
      if (!(error instanceof NoteExistsError)) throw error
      note = await this.notes.save(
        `${prefix} ${requestId.slice(0, 8)}.md`,
        text
      )
    }
    if (!note.id || !note.storageId) {
      throw new WikiInputError('The note storage gave no note identity.')
    }
    return { storageId: note.storageId, noteId: note.id }
  }

  /** A new operation row. Fields that a kind does not use stay null. */
  private newOperation(
    fields: Pick<
      WikiOperationRow,
      'kind' | 'phase' | 'requestId' | 'requestDigest' | 'wikiIds'
    > &
      Partial<WikiOperationRow>
  ): WikiOperationRow {
    return {
      id: randomUUID(),
      state: 'queued',
      question: null,
      deduplication: 'content',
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
      requester: null,
      routeProposal: null,
      result: null,
      answerText: null,
      answerHash: null,
      citations: null,
      error: null,
      createdAt: this.now().toISOString(),
      startedAt: null,
      finishedAt: null,
      expiresAt: null,
      ...fields
    }
  }

  /**
   * Starts the librarian of a new operation. An explicit choice wins, then the
   * model of the requesting chat, then the librarian template. Without any of
   * them the operation waits for the user's choice.
   */
  private async launch(
    id: string,
    choice: AgentStartChoice | undefined,
    requester: WikiRequester
  ): Promise<WikiOperation> {
    const launch = choice
      ? await this.resolveChoice(choice)
      : (this.chatLaunch(requester.sessionId) ?? this.defaultLaunch())
    if (!launch) {
      this.ingest.updateOperation(id, { state: 'awaiting_choice' })
      this.arm(id, WIKI_CHOICE_WAIT_MS, () =>
        this.cancelInternal(id, 'No librarian was chosen in time.')
      )
      this.changed(id, 'awaiting_choice')
      return this.get(id)
    }
    this.ingest.updateOperation(id, {
      presetId: launch.presetId,
      launch: launch.launch ?? null
    })
    void this.begin(id, requester.deviceId)
    return this.get(id)
  }

  /** A chat librarian repeats the preset, model and level of the chat (ADR 0157). */
  private chatLaunch(sessionId: string | undefined): LibrarianLaunch | null {
    const session = sessionId ? this.registry.get(sessionId) : undefined
    if (!session) return null
    return {
      presetId: session.presetId,
      launch: session.modelLaunch() ?? undefined
    }
  }

  private defaultLaunch(): LibrarianLaunch | null {
    const template = this.templates
      .list()
      .find(item => item.roles.includes(DEFAULT_LIBRARIAN_ROLE))
    if (!template) return null
    return {
      presetId: template.presetId,
      launch: this.templates.resolve(template.id, template.revision)
    }
  }

  private async resolveChoice(
    choice: AgentStartChoice
  ): Promise<LibrarianLaunch> {
    if ('presetId' in choice) {
      const preset = this.registry
        .listPresets()
        .find(item => item.id === choice.presetId && item.available)
      if (!preset) {
        throw new WikiInputError('The selected agent is unavailable.')
      }
      return { presetId: preset.id }
    }
    const launch = this.templates.resolve(
      choice.templateId,
      choice.templateRevision
    )
    return { presetId: launch.presetId, launch }
  }

  private skipDuplicate(
    operation: WikiOperationRow,
    target: WikiOperationTargetRow
  ): boolean {
    const duplicate = this.ingest.duplicateNote(operation, target.wikiId)
    if (!duplicate) return false
    this.ingest.putTarget({
      ...target,
      state: 'skipped',
      phase: 'deduplicated',
      sourceId: duplicate.id,
      receipt: skippedReceipt(duplicate),
      updatedAt: this.now().toISOString()
    })
    return true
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
              : 0,
          lint: lintWorkOf(operation.result)
        }
      : { report: null, imagesSkipped: 0, lint: null }
  }

  /** Result column value. A lint keeps its work record, other kinds none. */
  private storedJson(result: StoredResult): Record<string, unknown> {
    const { lint, ...rest } = result
    return lint ? withLintWork(rest, lint) : rest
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
      ? { report: null, imagesSkipped: 0, lint: null }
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
      requesterSessionId: requesterSessionId(row.requester),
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

/** Planner input of a page that the tool already read and checked. */
function toMergePage(page: WikiPage): WikiMergePage {
  return {
    slug: page.slug,
    title: page.title,
    // The caller refuses a page without a type before this call.
    type: page.type ?? 'concept',
    tags: page.tags,
    sources: page.sources.map(source => source.ref),
    body: page.body
  }
}

function isActiveLint(row: WikiOperationRow): boolean {
  return row.kind === 'lint' && !isTerminalOperationState(row.state)
}

/** File name of a chat source: no path or link characters, short. */
function noteName(title: string): string {
  const name = Array.from(
    title
      .replace(/[\\/:*?"<>|#^[\]\p{Cc}]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  )
    .slice(0, WIKI_SOURCE_TITLE_MAX)
    .join('')
    .replace(/[. ]+$/, '')
  return name || 'Chat source'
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

function launchOf(
  row: WikiOperationRow
): AgentModelLaunch | AgentLaunch | undefined {
  const value = row.launch
  if (
    !isRecord(value) ||
    typeof value.presetId !== 'string' ||
    typeof value.modelId !== 'string' ||
    !(value.level === null || typeof value.level === 'string')
  ) {
    return undefined
  }
  const launch = {
    presetId: value.presetId,
    modelId: value.modelId,
    level: value.level
  }
  return typeof value.templateId === 'string' &&
    typeof value.templateRevision === 'number'
    ? {
        ...launch,
        templateId: value.templateId,
        templateRevision: value.templateRevision
      }
    : launch
}
