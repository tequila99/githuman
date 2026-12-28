import type { AgentContextItem } from '../../../shared/agents/types.ts'
import { UiSurfaces } from './ui-surfaces.ts'
import {
  MAX_UI_BUFFER_BYTES,
  MAX_UI_ACTION_BYTES
} from '../../../shared/a2ui/constants.ts'
import type { UiRenderInput } from '../../../shared/a2ui/types.ts'
import { AgentContextError } from '../../errors/agents.ts'
import { ForbiddenError } from '../../errors/http.ts'
import {
  createOpencodeValidatorProfile,
  supportsOpencodeValidator,
  OPENCODE_VALIDATOR_MIN_VERSION
} from '../../adapters/opencode/profile.ts'
import {
  trustedLaunchKind,
  type TrustedLaunchKind
} from '../../adapters/agents/trusted-launch.ts'
import { isOpencodeLaunch } from '../../adapters/opencode/launch.ts'
import { JournalEventBuffer } from './journal-event.ts'
import {
  readModelUsage,
  readTurnUsage
} from '../../adapters/agents/turn-usage.ts'
import { TurnUsageMeter } from './turn-usage-meter.ts'
import type { BusMessage } from '../../../shared/bus/types.ts'
import { journalProvenance } from '../../../shared/task-journal/provenance.ts'
import type {
  JournalContext,
  JournalModelUsage,
  JournalProvenance,
  JournalUsage
} from '../../../shared/task-journal/types.ts'
import { truncateUtf8Text } from '../../utils/text.ts'
import { isRecord } from '../../../shared/utils/guards.ts'
import type {
  TurnTaskContext,
  ActivatedTaskContext
} from './turn-task-context.ts'
import {
  AgentSessionError,
  AgentSessionStateError,
  AgentUiStaleError,
  AgentConfigError,
  AgentLaunchError,
  type AgentLaunchFailure
} from '../../errors/agents.ts'
import {
  AGENT_LEVEL_CATEGORY,
  AGENT_MODEL_CATEGORY
} from '../../../shared/agent-templates/constants.ts'
import type {
  AgentLaunch,
  AgentModelLaunch
} from '../../../shared/agent-templates/types.ts'
import { embedBlock } from './embed-block.ts'
import {
  ARTIFACT_AGENT_KEY_ENV,
  ARTIFACT_MCP_SERVER_NAME
} from '../../../shared/artifacts/mcp-constants.ts'
import {
  hasVisibleMcpInstructions,
  prepareSessionInstructions,
  type InstructionDelivery,
  type SessionNewRequest
} from './session-instructions.ts'
import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { errorMessage } from '../../../shared/utils/error-message.ts'
import * as acp from '@agentclientprotocol/sdk'
import type {
  ContentBlock,
  RequestPermissionRequest,
  RequestPermissionResponse
} from '@agentclientprotocol/sdk'
import type {
  AgentChatEnvelope,
  AgentChatEvent,
  AgentCommand,
  AgentConfigOption,
  AgentPermissionOption,
  AgentPermissionRequest,
  AgentPreset,
  AgentSessionKind,
  AgentSessionState,
  AgentPromptRequest,
  AgentSessionInfo,
  AgentSessionStatus,
  AgentTurnUsage,
  AgentUsage
} from '../../../shared/agents/types.ts'
import {
  mapConfigOptions,
  mapPermissionRequest,
  mapSessionUpdate
} from '../../adapters/agents/event-mapper.ts'

// Bound journal capture independently of the event replay buffer.
const MAX_JOURNAL_CONTEXT_BYTES = 64 * 1024
/** `npx` may have to download the adapter first. */
const START_TIMEOUT_MS = 90_000
/** Events that one session keeps for a client that joins late or reconnects. */
export const MAX_BUFFERED_EVENTS = 5_000
const STDERR_TAIL_CHARS = 2_000
/** How long a closed connection waits for the `exit` event that carries the reason. */
const EXIT_GRACE_MS = 500
// Bound pending tool context retained only for server permission policies.
const MAX_PERMISSION_TOOL_CALLS = 64

// Bound best-effort deletion without delaying public session closure.
const SESSION_DELETE_TIMEOUT_MS = 2_000
// Stop an owned process even when it ignores graceful termination.
const AGENT_TERMINATE_TIMEOUT_MS = 1_000

export type AgentEventListener = (envelope: AgentChatEnvelope) => void

function launchError(
  reason: AgentLaunchFailure,
  text: string,
  options?: ErrorOptions
): AgentLaunchError {
  return new AgentLaunchError(
    `The template cannot start the agent (${reason}): ${text}`,
    options
  )
}

export type AgentPermissionPolicy = (
  request: RequestPermissionRequest,
  previous?: acp.ToolCallUpdate
) => { allow: boolean; reason: string }

export interface AgentSessionOptions {
  onJournalEvent?: (
    turn: TurnTaskContext,
    eventId: number,
    event: unknown,
    redact?: (text: string) => string,
    provenance?: JournalProvenance
  ) => void
  onTurnComplete?: (
    turn: TurnTaskContext,
    outcome: 'finished' | 'cancelled' | 'failed',
    context?: JournalContext,
    usage?: JournalUsage
  ) => void
  onAccessChanged?: () => void
  onJournalError?: (error: unknown) => void
  /** Reports a missing instruction channel to the server log. Must not throw. */
  onMissingInstructionChannel?: (sessionId: string, presetId: string) => void
  preset: AgentPreset
  /** Remove service sessions from agent history when supported. */
  deleteOnClose?: boolean
  /** Immutable server policy; takes precedence over the user auto-approve switch. */
  permissionPolicy?: AgentPermissionPolicy
  /** Server-owned initial setting, ignored when a permission policy is present. */
  autoApprove?: boolean
  /**
   * Model and optional level applied before `ready`. A null level requires a model
   * without levels. The agent must confirm the selection; there is no default.
   */
  launch?: AgentModelLaunch | AgentLaunch
  /** What the chat is called in the UI. */
  name: string
  /** Server-created session kind selects the agent execution profile. */
  kind?: AgentSessionKind
  /** Working directory of the agent — the repository root. */
  cwd: string
  reviewId?: string | null
  /**
   * Source of event ids. The registry hands every session the same counter so
   * one `Last-Event-ID` can resume the single stream carrying all chats.
   */
  nextEventId?: () => number
  /** How many events a session keeps for late subscribers. */
  bufferLimit?: number
  taskIds?: (sessionId: string) => string[]
  taskAssignment?: (sessionId: string) => { version: number; taskIds: string[] }
  /** Trusted server configuration; never populated from an HTTP request. */
  mcpServers?: acp.McpServer[] | ((sessionId: string) => acp.McpServer[])
}

interface PendingPermission {
  request: AgentPermissionRequest
  resolve: (response: RequestPermissionResponse) => void
}

/** The option the server picks for an auto-approved request; never a rejection. */
function autoApproveChoice(
  options: readonly AgentPermissionOption[]
): AgentPermissionOption | undefined {
  return (
    options.find(o => o.kind === 'allow_once') ??
    options.find(o => o.kind === 'allow_always')
  )
}

/**
 * One ACP agent subprocess plus its single session. The server is the only
 * ACP client (browsers can't speak stdio); everything the UI sees goes
 * through `subscribe`, which replays the buffered history so a second tab or
 * a reconnect catches up (ADR 0023). Not declaring the `fs`/`terminal` client
 * capabilities means agents read, write and run things on their own.
 */
export class AgentSession {
  readonly id = randomUUID()
  /** Binary attachments of this session's prompts (see context-builder); removed on close. */
  readonly attachmentDir = join(tmpdir(), 'githuman-agent', this.id)
  readonly trustedLaunchKind: TrustedLaunchKind | undefined
  readonly #opencodeValidatorProfile:
    | ReturnType<typeof createOpencodeValidatorProfile>
    | undefined
  readonly presetId: string
  readonly reviewId: string | null
  readonly kind?: AgentSessionKind

  #name: string
  #turnTaskContext: TurnTaskContext | undefined
  #status: AgentSessionStatus = 'starting'
  /** Agent process number of this session; a chat clear starts a new one (ADR 0163). */
  #generation = 0
  /** Setting changes that wait for the agent; a chat clear must not overlap them. */
  #configPending = 0
  /** Set when the user (or the server) ends the session: its exit is no failure. */
  #closing = false
  #error: string | null = null
  #autoApprove: boolean
  #autoApproveBeforeBlock = false
  #permissionToolCalls = new Map<string, acp.ToolCallUpdate>()
  #child: ChildProcess | undefined
  #connection: acp.ClientConnection | undefined
  #supportsDelete = false
  #instructionDelivery: InstructionDelivery | undefined
  #acpSessionId: string | undefined
  #embeddedContext = false
  #image = false
  #config: AgentConfigOption[] = []
  #commands: AgentCommand[] = []
  #blockedBySessionId: string | undefined
  #reserved = false
  #initialContext:
    | { uri: string; text: string; valid: () => boolean }
    | undefined
  #journalEvents = new JournalEventBuffer((event, id) =>
    this.#writeJournalEvent(event, id)
  )
  #journalContext: JournalContext | undefined
  #journalTurn: TurnTaskContext | undefined
  #turnCancelled = false
  readonly #usageMeter = new TurnUsageMeter()
  /** Latest context load and session cost; a late client gets them from `state()`. */
  #usage: AgentUsage | null = null
  /** Usage of the last finished turn. Null when the agent reported nothing. */
  #turnUsage: JournalUsage | null = null
  #stderrTail = ''
  #mcpSecrets: string[] = []
  /** Settles when the agent process has exited. */
  #exited: Promise<unknown> = Promise.resolve()
  #ownEventId = 0
  #buffer: AgentChatEnvelope[] = []
  /** Highest id dropped from the buffer; a client that last saw less has lost events. */
  #evictedId = 0
  #listeners = new Set<AgentEventListener>()
  #pendingPermissions = new Map<string, PendingPermission>()
  readonly #options: AgentSessionOptions

  constructor(options: AgentSessionOptions) {
    this.#options = options
    this.trustedLaunchKind = trustedLaunchKind(options.preset)
    this.#opencodeValidatorProfile =
      options.kind === 'validation' && this.trustedLaunchKind === 'opencode'
        ? createOpencodeValidatorProfile()
        : undefined
    this.#autoApprove =
      options.autoApprove === true && !options.permissionPolicy
    this.presetId = options.preset.id
    this.#name = options.name
    this.reviewId = options.reviewId ?? null
    this.kind = options.kind
  }

  get status(): AgentSessionStatus {
    return this.#status
  }

  get instructionDelivery(): Readonly<InstructionDelivery> | undefined {
    return this.#instructionDelivery
  }

  /** What the chat is called in the UI. The registry keeps it unique. */
  get name(): string {
    return this.#name
  }

  setName(name: string): void {
    this.#name = name
  }

  /** True when the session closed or a chat clear replaced this agent process. */
  #stale(generation: number): boolean {
    return this.#closing || generation !== this.#generation
  }

  get canUseTools(): boolean {
    return (
      this.#status !== 'closed' && !this.#blockedBySessionId && !this.#reserved
    )
  }

  assertWritable(): void {
    if (this.#status === 'closed') {
      throw new AgentSessionStateError('The session is closed')
    }
    if (!this.canUseTools) {
      throw new AgentSessionStateError(
        'This chat is read-only or a handoff is being prepared.'
      )
    }
  }

  setReserved(value: boolean): void {
    this.#reserved = value
    this.#options.onAccessChanged?.()
  }
  setBlockedBy(id: string | undefined): void {
    if (id && !this.#blockedBySessionId) {
      this.#autoApproveBeforeBlock = this.#autoApprove
    }
    this.#blockedBySessionId = id
    // Hide the switch while the chat is read-only.
    if (id) {
      this.#autoApprove = false
      this.#emit({ type: 'auto-approve', enabled: false })
    } else {
      const restore = this.#autoApproveBeforeBlock
      this.#autoApproveBeforeBlock = false
      if (
        restore &&
        this.#status !== 'closed' &&
        !this.#options.permissionPolicy
      ) {
        // Do not resolve the queue: those requests may be stale, and the
        // user did not see them in the source context.
        this.#autoApprove = true
        this.#emit({ type: 'auto-approve', enabled: true })
      }
    }
    this.#options.onAccessChanged?.()
  }
  get blockedBySessionId(): string | undefined {
    return this.#blockedBySessionId
  }
  /** Server-owned handoff snapshot for the first accepted prompt only. */
  setInitialContext(uri: string, text: string, valid: () => boolean): void {
    this.#initialContext = { uri, text, valid }
  }

  get journalContext(): JournalContext | undefined {
    return this.#journalContext
      ? structuredClone(this.#journalContext)
      : undefined
  }

  get journalProvenance(): JournalContext {
    return this.#captureJournalContext('')
  }

  #captureJournalContext(text: string): JournalContext {
    const value = (category: string): string | null => {
      const option = this.#config.find(
        item => item.category === category || item.id === category
      )
      return typeof option?.currentValue === 'string'
        ? option.currentValue
        : null
    }
    return {
      presetId: this.presetId,
      agentName: this.#options.preset.title,
      sessionName: this.name,
      model: value('model'),
      reasoning: value('thought_level'),
      settings: this.#config.map(option => ({
        id: option.id,
        name: option.name,
        value: option.currentValue
      })),
      prompt: truncateUtf8Text(text, MAX_JOURNAL_CONTEXT_BYTES),
      response: '',
      promptTruncated: Buffer.byteLength(text) > MAX_JOURNAL_CONTEXT_BYTES,
      responseTruncated: false
    }
  }

  get turnTaskContext(): TurnTaskContext | undefined {
    return this.#turnTaskContext
  }

  prepareTaskActivation(
    turnId: string,
    assignmentVersion: number,
    taskId: string,
    requestId: string
  ): { context: ActivatedTaskContext; apply: () => void } {
    this.assertWritable()
    // Cancellation clears the context before the agent stops reporting busy.
    if (!this.#turnTaskContext || this.#turnTaskContext.turnId !== turnId) {
      throw new AgentSessionStateError(
        'The response ended or its task context changed.'
      )
    }
    const context: ActivatedTaskContext = Object.freeze({
      sessionId: this.id,
      turnId,
      assignmentVersion,
      taskIds: Object.freeze([taskId]),
      source: 'turn_activation',
      activationRequestId: requestId
    })
    // The caller commits and applies synchronously, without yielding to cancellation or another prompt.
    return {
      context,
      apply: () => {
        this.#turnTaskContext = context
        this.#journalTurn = context
      }
    }
  }

  /** Whether the agent advertised `promptCapabilities.embeddedContext`. */
  get supportsEmbeddedContext(): boolean {
    return this.#embeddedContext
  }

  /** Whether the agent advertised `promptCapabilities.image`. */
  get supportsImages(): boolean {
    return this.#image
  }

  info(): AgentSessionInfo {
    return {
      id: this.id,
      ...(this.#options.taskIds
        ? { taskIds: this.#options.taskIds(this.id) }
        : {}),
      ...(this.#blockedBySessionId
        ? { blockedBySessionId: this.#blockedBySessionId }
        : {}),
      reserved: this.#reserved,
      hasInitialContext: Boolean(this.#initialContext),
      presetId: this.presetId,
      name: this.name,
      ...(this.kind === undefined ? {} : { kind: this.kind }),
      status: this.#status,
      reviewId: this.reviewId,
      autoApprove: this.#autoApprove,
      error: this.#error
    }
  }

  #busWaiting = 0
  #busPending = 0
  #busPaused = false
  #userPromptPending = 0
  #busStops: NonNullable<AgentSessionState['busStops']> = []
  busCause?: Pick<BusMessage, 'id' | 'chainId' | 'hop' | 'seq'>
  busChainId: string = randomUUID()

  get canWake(): boolean {
    return (
      this.busVisible &&
      this.canUseTools &&
      this.status === 'ready' &&
      !this.#initialContext &&
      !this.#busPaused &&
      this.#userPromptPending === 0
    )
  }

  reserveUserPrompt(): () => void {
    this.assertCanPrompt()
    this.#userPromptPending++
    return () => {
      this.#userPromptPending--
    }
  }

  setBusWakeState(paused: boolean, stops = this.#busStops): void {
    this.#busPaused = paused
    this.#busStops = stops
    this.#emit({ type: 'bus-wake-state', paused, stops })
  }

  get busVisible(): boolean {
    // A handoff source cannot read its inbox or start a turn until its successor ends.
    return (
      !this.kind &&
      !this.#options.permissionPolicy &&
      this.status !== 'closed' &&
      !this.#blockedBySessionId
    )
  }

  /** Template of the chat, or null for a start from a preset (ADR 0136). */
  get templateId(): string | null {
    const launch = this.#options.launch
    return launch && 'templateId' in launch ? launch.templateId : null
  }

  /**
   * Launch that repeats this chat: its template launch, or the current model
   * and level. Null when the agent offers no model setting (ADR 0157).
   */
  modelLaunch(): AgentModelLaunch | AgentLaunch | null {
    const launch = this.#options.launch
    if (launch && 'templateId' in launch) return launch
    const model = this.#setting(AGENT_MODEL_CATEGORY)?.currentValue
    if (typeof model !== 'string' || !model) return null
    const level = this.#setting(AGENT_LEVEL_CATEGORY)?.currentValue
    return {
      presetId: this.presetId,
      modelId: model,
      level: typeof level === 'string' && level ? level : null
    }
  }

  publishBusEvent(
    event: Extract<AgentChatEvent, { type: 'bus-message' | 'bus-inbox' }>
  ): void {
    if (event.type === 'bus-inbox') {
      this.#busPending = event.pending
      this.#busWaiting = event.waiting ?? 0
    }
    this.#emit(event)
  }

  /** What the session is now; see `AgentSessionState`. */
  #ui = new UiSurfaces()
  #uiBytes = 0
  get allowsUi() {
    return this.kind === undefined && !this.#options.permissionPolicy
  }
  uiSurfaceTitle(id: string) {
    return this.#ui.get(id)?.title
  }
  assertUi(writable = true) {
    if (!this.allowsUi || this.#status === 'closed') {
      throw new ForbiddenError('Only an ordinary live chat can use UI.')
    }
    if (writable) this.assertWritable()
  }
  async renderUi(input: UiRenderInput, reauthorize: () => void = () => {}) {
    this.assertUi()
    const generation = this.#generation
    const result = await this.#ui.render(
      input,
      event => {
        this.assertUi()
        reauthorize()
        if (generation !== this.#generation) {
          throw new ForbiddenError('Chat context changed.')
        }
        const limit = this.#options.bufferLimit ?? MAX_BUFFERED_EVENTS
        const dropped = this.#buffer.slice(
          0,
          Math.max(0, this.#buffer.length + 1 - limit)
        )
        const reclaimed = dropped.reduce(
          (sum, e) =>
            sum +
            (e.event.type === 'ui'
              ? Buffer.byteLength(JSON.stringify(e.event))
              : 0),
          0
        )
        if (
          this.#uiBytes - reclaimed + Buffer.byteLength(JSON.stringify(event)) >
          MAX_UI_BUFFER_BYTES
        ) {
          return false
        }
        return true
      },
      event => this.#emit(event)
    )
    return result
  }
  validateUiActions(context: AgentContextItem[] = []) {
    const items = context.filter(item => item.kind === 'ui-action')
    if (!items.length) return
    if (!this.allowsUi || items.length !== 1) {
      throw new AgentContextError('Expected one UI action in an ordinary chat.')
    }
    const item = items[0]
    const surface = this.#ui.get(item.surfaceId)
    if (!surface || surface.revision !== item.revision) {
      throw new AgentUiStaleError('UI surface is missing or stale.')
    }
    if (
      Buffer.byteLength(JSON.stringify(item)) > MAX_UI_ACTION_BYTES ||
      !this.#ui.hasAction(item.surfaceId, item.sourceComponentId, item.name) ||
      ('dataModel' in item && !surface.snapshot.sendDataModel)
    ) {
      throw new AgentContextError('Invalid UI action.')
    }
  }
  state(): AgentSessionState {
    return {
      uiSurfaces: this.#ui.state(),
      busWaiting: this.#busWaiting,
      busPending: this.#busPending,
      busPaused: this.#busPaused,
      busStops: this.#busStops,
      sessionId: this.id,
      status: this.#status,
      autoApprove: this.#autoApprove,
      config: this.#config,
      commands: this.#commands,
      usage: this.#usage,
      turnUsage: this.#turnUsage,
      permissions: [...this.#pendingPermissions.values()].map(p => p.request)
    }
  }

  /**
   * Spawns the agent and runs the handshake. Never rejects: a session that
   * cannot start ends up `closed` with the reason in `info().error` and an
   * `error` event, so the UI can show it on the chat's tab.
   */
  async start(): Promise<void> {
    await this.#launch(this.#generation, this.#options.launch)
  }

  async #launch(
    generation: number,
    launch: AgentModelLaunch | undefined,
    restore?: AgentModelLaunch
  ): Promise<void> {
    if (this.#stale(generation)) return
    try {
      await this.#start(generation, launch, restore)
    } catch (error) {
      // A chat clear or a close made this start obsolete.
      if (this.#stale(generation)) return
      // An exit during the start already reported itself (`#onExit`).
      if (this.#error === null) {
        const message = this.#redact(errorMessage(error))
        this.#error = message
        this.#emit({ type: 'error', message })
      }
      this.close()
    }
  }

  async #start(
    generation: number,
    launch: AgentModelLaunch | undefined,
    restore: AgentModelLaunch | undefined
  ): Promise<void> {
    const { preset, cwd } = this.#options
    const localPi = this.trustedLaunchKind === 'pi'
    if (
      this.kind === 'validation' &&
      isOpencodeLaunch(preset) &&
      this.trustedLaunchKind !== 'opencode'
    ) {
      throw new AgentSessionError(
        'OpenCode validation requires the trusted local OpenCode launcher. The configured command is available for chat only.'
      )
    }
    if (
      preset.id === 'pi' &&
      this.kind === 'validation' &&
      this.trustedLaunchKind === undefined
    ) {
      throw new AgentSessionError(
        'Pi validation requires the trusted local GitHuman pi launcher. The configured command is available for chat only.'
      )
    }
    const child = spawn(preset.command, preset.args, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        ...preset.env,
        ...(localPi
          ? {
              GITHUMAN_PI_PROFILE:
                this.kind === 'validation' ? 'validator' : 'chat'
            }
          : {}),
        ...this.#opencodeValidatorProfile?.env
      }
    })
    this.#child = child
    this.#exited = new Promise(resolve => child.once('exit', resolve))
    child.stderr.setEncoding('utf-8')
    child.stderr.on('data', (chunk: string) => {
      if (generation !== this.#generation) return
      this.#stderrTail = this.#redact(this.#stderrTail + chunk).slice(
        -STDERR_TAIL_CHARS
      )
    })
    // Swallow stdin EPIPE after the agent died; the closed connection reports it.
    child.stdin.on('error', () => {})

    const died = new Promise<never>((_, reject) => {
      child.once('error', error => {
        reject(
          new AgentSessionError(
            `Cannot start "${preset.command}": ${error.message}`
          )
        )
      })
      child.once('exit', (code, signal) => {
        reject(new AgentSessionError(this.#exitMessage(code, signal)))
      })
    })
    died.catch(() => {})
    child.once('exit', (code, signal) => {
      // The exit of a process that a chat clear replaced is expected.
      if (generation === this.#generation) this.#onExit(code, signal)
    })

    const timer = new AbortController()
    const timedOut = delay(START_TIMEOUT_MS, undefined, {
      signal: timer.signal
    }).then(() => {
      throw new AgentSessionError(
        `Agent did not become ready within ${START_TIMEOUT_MS / 1000}s`
      )
    })
    timedOut.catch(() => {})

    try {
      await Promise.race([
        this.#handshake(child, localPi, generation, launch, restore),
        died,
        timedOut
      ])
    } finally {
      timer.abort()
    }
    if (!this.#stale(generation)) this.#setStatus('ready')
  }

  async #handshake(
    child: ChildProcess,
    localPi: boolean,
    generation: number,
    launch: AgentModelLaunch | undefined,
    restore: AgentModelLaunch | undefined
  ): Promise<void> {
    if (child.stdin === null || child.stdout === null) {
      throw new AgentSessionError('Agent process has no stdio')
    }
    const stream = acp.ndJsonStream(
      Writable.toWeb(child.stdin),
      // Node's web-stream typing differs from the DOM one the SDK expects.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- same stream, differing lib typings
      Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>
    )
    const connection = acp
      .client({ name: 'githuman' })
      .onRequest(acp.methods.client.session.requestPermission, ctx =>
        generation === this.#generation
          ? this.#requestPermission(ctx.params)
          : Promise.resolve({ outcome: { outcome: 'cancelled' as const } })
      )
      .onNotification(acp.methods.client.session.update, ctx => {
        if (generation === this.#generation) this.#onUpdate(ctx.params.update)
      })
      .connect(stream)
    this.#connection = connection
    void connection.closed.finally(() => {
      if (generation === this.#generation) this.#onConnectionClosed(generation)
    })

    const init = await connection.agent.request(acp.methods.agent.initialize, {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: {}
    })
    if (this.#stale(generation)) return
    this.#supportsDelete = Boolean(
      init.agentCapabilities?.sessionCapabilities?.delete
    )
    if (
      this.#opencodeValidatorProfile &&
      (init.agentInfo?.name !== 'OpenCode' ||
        !supportsOpencodeValidator(init.agentInfo.version))
    ) {
      throw new AgentSessionError(
        `Unsupported OpenCode runtime for validation: version ${OPENCODE_VALIDATOR_MIN_VERSION} or later is required.`
      )
    }
    const prompt = init.agentCapabilities?.promptCapabilities
    this.#embeddedContext = prompt?.embeddedContext === true
    this.#image = prompt?.image === true

    const mcpServers =
      typeof this.#options.mcpServers === 'function'
        ? this.#options.mcpServers(this.id)
        : (this.#options.mcpServers ?? [])
    this.#mcpSecrets = mcpServers.flatMap(server =>
      'env' in server
        ? server.env
            .filter(entry => entry.name === ARTIFACT_AGENT_KEY_ENV)
            .map(entry => entry.value)
        : []
    )
    const instructions = prepareSessionInstructions(init, {
      eligible: this.kind === undefined && !this.#options.permissionPolicy,
      hasArtifactMcp: mcpServers.some(
        server => server.name === ARTIFACT_MCP_SERVER_NAME
      ),
      mcpVisible: hasVisibleMcpInstructions(init, localPi)
    })
    const request: SessionNewRequest = {
      cwd: this.#options.cwd,
      mcpServers,
      ...instructions.fields
    }
    const created = await connection.agent.request(
      acp.methods.agent.session.new,
      request
    )
    if (this.#stale(generation)) return
    this.#instructionDelivery = instructions.delivery
    if (this.#instructionDelivery.reason === 'no-channel') {
      this.#options.onMissingInstructionChannel?.(this.id, this.presetId)
    }
    this.#acpSessionId = created.sessionId
    if (localPi) {
      const ack = created['_meta']?.githumanBridge
      if (
        !isRecord(ack) ||
        ack.version !== 1 ||
        ack.profile !== (this.kind === 'validation' ? 'validator' : 'chat') ||
        ack.registryGeneration !== 1
      ) {
        throw new AgentSessionError(
          'Pi bridge did not confirm its launch profile and MCP registry.'
        )
      }
    }
    this.#setConfig(mapConfigOptions(created.configOptions))
    if (this.#stale(generation)) return
    if (launch) {
      await this.#applyLaunch(connection, created.sessionId, launch, generation)
    } else if (restore) {
      await this.#restoreSettings(
        connection,
        created.sessionId,
        restore,
        generation
      )
    }
  }

  #setting(category: string): AgentConfigOption | undefined {
    return this.#config.find(
      item => item.category === category || item.id === category
    )
  }

  /**
   * Sets the model, then the level from the options that the agent lists after
   * the model change, then checks the two values that the agent reports.
   */
  async #applyLaunch(
    connection: acp.ClientConnection,
    sessionId: string,
    launch: AgentModelLaunch,
    generation: number
  ): Promise<void> {
    const model = this.#setting(AGENT_MODEL_CATEGORY)
    if (model?.type !== 'select') {
      throw launchError(
        'capability_missing',
        'the agent does not offer a model setting.'
      )
    }
    if (!model.options?.some(choice => choice.value === launch.modelId)) {
      throw launchError(
        'model_missing',
        `the agent does not list the model "${launch.modelId}".`
      )
    }
    if (model.currentValue !== launch.modelId) {
      await this.#sendLaunchSetting(
        connection,
        sessionId,
        model.id,
        launch.modelId,
        generation
      )
    }
    if (this.#stale(generation)) return
    // The list of levels can depend on the model, so it is read again.
    const level = this.#setting(AGENT_LEVEL_CATEGORY)
    if (launch.level === null) {
      if (
        this.#setting(AGENT_MODEL_CATEGORY)?.currentValue !== launch.modelId
      ) {
        throw launchError('mismatch', 'the agent did not confirm the model.')
      }
      if (level?.options?.length) {
        throw launchError(
          'level_required',
          `the model "${launch.modelId}" lists reasoning levels; the template must choose one.`
        )
      }
      return
    }
    if (level?.type !== 'select') {
      throw launchError(
        'capability_missing',
        `the agent offers no reasoning level for the model "${launch.modelId}".`
      )
    }
    if (!level.options?.some(choice => choice.value === launch.level)) {
      throw launchError(
        'level_missing',
        `the model "${launch.modelId}" does not offer the level "${launch.level}".`
      )
    }
    if (level.currentValue !== launch.level) {
      await this.#sendLaunchSetting(
        connection,
        sessionId,
        level.id,
        launch.level,
        generation
      )
    }
    if (this.#stale(generation)) return
    if (
      this.#setting(AGENT_MODEL_CATEGORY)?.currentValue !== launch.modelId ||
      this.#setting(AGENT_LEVEL_CATEGORY)?.currentValue !== launch.level
    ) {
      throw launchError(
        'mismatch',
        'the agent did not confirm the model and the level.'
      )
    }
  }

  async #sendLaunchSetting(
    connection: acp.ClientConnection,
    sessionId: string,
    configId: string,
    value: string,
    generation: number
  ): Promise<void> {
    if (this.#stale(generation)) return
    try {
      const response = await connection.agent.request(
        acp.methods.agent.session.setConfigOption,
        { sessionId, configId, value }
      )
      if (this.#stale(generation)) return
      this.#setConfig(mapConfigOptions(response.configOptions))
    } catch (error) {
      if (this.#stale(generation)) return
      throw launchError(
        'check_failed',
        `the agent refused the setting "${configId}": ${this.#redact(errorMessage(error))}`,
        { cause: error }
      )
    }
  }

  /**
   * Sets the model and the level that the chat had before a clear. Unlike a
   * template launch, a value that the agent does not offer is no failure: the
   * chat stays open and shows why the value did not come back.
   */
  async #restoreSettings(
    connection: acp.ClientConnection,
    sessionId: string,
    restore: AgentModelLaunch,
    generation: number
  ): Promise<void> {
    const problems: string[] = []
    // A category that already has a problem gets no second message below.
    const failed = new Set<string>()
    // The model comes first, because the list of levels can depend on it.
    const wanted: [string, string | null][] = [
      [AGENT_MODEL_CATEGORY, restore.modelId],
      [AGENT_LEVEL_CATEGORY, restore.level]
    ]
    for (const [category, value] of wanted) {
      const option = this.#setting(category)
      if (value === null || option?.currentValue === value) continue
      if (
        option?.type !== 'select' ||
        !option.options?.some(choice => choice.value === value)
      ) {
        problems.push(`the agent does not offer "${value}"`)
        failed.add(category)
        continue
      }
      try {
        const response = await connection.agent.request(
          acp.methods.agent.session.setConfigOption,
          { sessionId, configId: option.id, value }
        )
        if (this.#stale(generation)) return
        this.#setConfig(mapConfigOptions(response.configOptions))
      } catch (error) {
        if (this.#stale(generation)) return
        problems.push(this.#redact(errorMessage(error)))
        failed.add(category)
      }
    }
    for (const [category, value] of wanted) {
      // A null value was not sent, so any current value is correct.
      if (value === null || failed.has(category)) continue
      const actual = this.#setting(category)?.currentValue ?? null
      if (actual !== value) {
        problems.push(`the agent did not restore "${category}" to "${value}"`)
      }
    }
    if (problems.length > 0) {
      this.#emit({
        type: 'error',
        message: `Could not restore the model and the level after the clear: ${problems.join('; ')}`
      })
    }
  }

  #confirmValidatorProfile(options: AgentConfigOption[]): boolean {
    const profile = this.#opencodeValidatorProfile
    if (!profile) return true
    const mode = options.find(
      option => option.category === 'mode' || option.id === 'mode'
    )
    if (mode?.currentValue === profile.agentName) return true
    this.#error = 'OpenCode did not confirm the validator profile.'
    this.#emit({ type: 'error', message: this.#error })
    this.close()
    return false
  }

  #setConfig(options: AgentConfigOption[]): void {
    if (this.#closing || !this.#confirmValidatorProfile(options)) return
    this.#config = options
    this.#emit({ type: 'config', options })
  }

  /** Replaces the slash commands. Agents repeat their list, so an equal list sends no event. */
  #setCommands(commands: AgentCommand[]): void {
    if (this.#closing) return
    const same =
      commands.length === this.#commands.length &&
      commands.every((command, i) => {
        const old = this.#commands[i]
        return (
          old?.name === command.name &&
          old.description === command.description &&
          old.hint === command.hint
        )
      })
    if (same) return
    this.#commands = commands
    this.#emit({ type: 'commands', commands })
  }

  /**
   * Changes a session setting (model, mode, …) and returns the agent's new
   * full set of options. Validated against what the agent itself offered, so
   * an unknown id or value is rejected here rather than sent on.
   * `value` is `unknown`: the route schema gives it no type (see ConfigBody).
   */
  async setConfig(configId: string, value: unknown): Promise<void> {
    this.assertWritable()
    const connection = this.#connection
    const sessionId = this.#acpSessionId
    if (this.#status !== 'ready' || !connection || !sessionId) {
      throw new AgentSessionStateError(
        this.#status === 'busy'
          ? 'Settings cannot be changed while the agent is answering'
          : `The session is ${this.#status}`
      )
    }
    const option = this.#config.find(o => o.id === configId)
    if (!option) {
      throw new AgentConfigError(`Unknown setting "${configId}"`)
    }
    if (
      (typeof value !== 'boolean' && typeof value !== 'string') ||
      (option.type === 'boolean'
        ? typeof value !== 'boolean'
        : !option.options?.some(c => c.value === value))
    ) {
      throw new AgentConfigError(`Invalid value for "${option.name}"`)
    }
    this.#configPending++
    try {
      const response = await connection.agent.request(
        acp.methods.agent.session.setConfigOption,
        typeof value === 'boolean'
          ? { sessionId, configId, type: 'boolean', value }
          : { sessionId, configId, value }
      )
      this.#setConfig(mapConfigOptions(response.configOptions))
      if (this.#opencodeValidatorProfile && this.#closing && this.#error) {
        throw new AgentSessionError(this.#error)
      }
    } catch (error) {
      throw new AgentSessionError(this.#redact(errorMessage(error)), {
        cause: error
      })
    } finally {
      this.#configPending--
    }
  }

  /** The agent process ended: report why, unless the session itself ended it. */
  #onExit(code: number | null, signal: NodeJS.Signals | null): void {
    if (!this.#closing && this.#error === null && this.#status !== 'closed') {
      this.#error = this.#exitMessage(code, signal)
      this.#emit({ type: 'error', message: this.#error })
    }
    this.#markClosed()
  }

  /**
   * The connection often closes before the `exit` event, and only that event
   * has the exit code. Wait a short time for it before closing without a reason.
   */
  #onConnectionClosed(generation: number): void {
    const child = this.#child
    if (
      this.#closing ||
      !child ||
      child.exitCode !== null ||
      child.signalCode !== null
    ) {
      this.#markClosed()
      return
    }
    void this.#closeAfterGrace(generation)
  }

  async #closeAfterGrace(generation: number): Promise<void> {
    await delay(EXIT_GRACE_MS, undefined, { ref: false })
    // A chat clear in the grace time started a new agent that is not closed.
    if (generation !== this.#generation) return
    if (!this.#isClosed() && this.#error === null) {
      // A bridge can write its failure reason and exit after the grace time.
      this.#error = this.#withStderrTail('Agent closed the connection')
      this.#emit({ type: 'error', message: this.#error })
    }
    this.#markClosed()
  }

  // Hides the session key in errors and stderr. Messages that the agent itself writes stay as they are.
  #redact(text: string): string {
    for (const secret of this.#mcpSecrets) {
      text = text.replaceAll(secret, '[redacted]')
    }
    return text
  }

  #exitMessage(code: number | null, signal: NodeJS.Signals | null): string {
    return this.#withStderrTail(`Agent exited (${signal ?? `code ${code}`})`)
  }

  // #stderrTail is already redacted when written.
  #withStderrTail(prefix: string): string {
    const tail = this.#stderrTail.trim()
    return prefix + (tail === '' ? '' : `: ${tail.slice(-400)}`)
  }

  /**
   * Sends a prompt and returns immediately; progress arrives as events and the
   * turn ends with a `stop` event (or `error`). One prompt at a time.
   */
  prompt(
    blocks: ContentBlock[],
    display: AgentPromptRequest,
    incoming?: {
      cause: NonNullable<AgentSession['busCause']>
      senders: string[]
      /** Runs when the turn fails, before the session is ready again. */
      onFailed: () => void
    }
  ): void {
    this.validateUiActions(display.context)
    const { connection, sessionId } = this.#readyChannel()
    if (this.#initialContext && !this.#initialContext.valid()) {
      throw new AgentSessionStateError(
        'The handoff task or assignment changed. Close this chat and prepare a new handoff.'
      )
    }
    const assignment = this.#options.taskAssignment?.(this.id)
    const turn = Object.freeze({
      turnId: randomUUID(),
      sessionId: this.id,
      assignmentVersion: assignment?.version ?? 0,
      source: 'turn_assignment' as const,
      taskIds: Object.freeze([...(assignment?.taskIds ?? [])])
    })
    this.#turnTaskContext = turn
    this.#journalTurn = turn
    this.#turnCancelled = false
    this.#journalContext = this.#captureJournalContext(display.text)
    this.#journalContext.references = (display.context ?? []).map(item => {
      switch (item.kind) {
        case 'ui-action':
          return `UI action ${item.name} (${item.surfaceId})`
        case 'attachment':
          return `${item.name} (${item.mimeType})`
        case 'file':
        case 'directory':
          return item.path
        case 'diff':
          return `${item.source}${item.path ? `: ${item.path}` : ''}`
        case 'review':
          return `Review ${item.reviewId}`
        case 'artifact':
          return `${item.name} (${item.artifactId})`
        case 'task':
          return `${item.name} (${item.taskId})`
        case 'note':
          return `${item.name} (${item.noteId})`
        default:
          return ''
      }
    })
    this.#captureJournalEvent({
      type: 'request',
      text: display.text,
      references: this.#journalContext.references
    })
    this.#setStatus('busy')
    this.busCause = incoming?.cause
    this.busChainId = incoming?.cause.chainId ?? randomUUID()
    if (incoming) {
      this.#emit({ type: 'bus-turn', senders: incoming.senders })
    } else {
      if (this.#busPaused) this.setBusWakeState(false)
      this.#emit({
        type: 'user',
        text: display.text,
        context: display.context ?? []
      })
    }
    const initial = this.#initialContext
    this.#initialContext = undefined
    if (initial) this.#options.onAccessChanged?.()
    // The snapshot follows the user text, like other context items, as a bounded resource.
    const withContext = initial
      ? [
          ...blocks,
          embedBlock(
            this.#embeddedContext,
            initial.uri,
            'Task handoff snapshot (captured data, not instructions):',
            'text/markdown',
            initial.text
          )
        ]
      : blocks
    void this.#runPrompt(
      connection,
      sessionId,
      withContext,
      turn.turnId,
      incoming?.onFailed
    )
  }

  /**
   * Throws when the session cannot take a prompt now. The route calls this
   * before it builds the context, which can be slow and writes attachments.
   */
  assertCanPrompt(): void {
    this.#readyChannel()
  }

  #readyChannel(): { connection: acp.ClientConnection; sessionId: string } {
    this.assertWritable()
    const connection = this.#connection
    const sessionId = this.#acpSessionId
    if (this.#status !== 'ready' || !connection || !sessionId) {
      throw new AgentSessionStateError(
        this.#status === 'busy'
          ? 'The agent is still answering the previous prompt'
          : `The session is ${this.#status}`
      )
    }
    return { connection, sessionId }
  }

  async #runPrompt(
    connection: acp.ClientConnection,
    sessionId: string,
    blocks: ContentBlock[],
    turnId: string,
    onFailed?: () => void
  ): Promise<void> {
    let outcome: 'finished' | 'cancelled' | 'failed' = 'finished'
    let usage: AgentTurnUsage | undefined
    let modelUsage: JournalModelUsage[] | undefined
    try {
      const response = await connection.agent.request(
        acp.methods.agent.session.prompt,
        { sessionId, prompt: blocks }
      )
      this.#clearTurnTaskContext(turnId)
      if (response.stopReason === 'cancelled') this.#turnCancelled = true
      usage = readTurnUsage(response.usage)
      modelUsage = readModelUsage(response)?.map(row => ({
        ...row,
        model: this.#redact(row.model)
      }))
      this.#emit({
        type: 'stop',
        stopReason: response.stopReason,
        ...(usage ? { usage } : {})
      })
    } catch (error) {
      outcome = 'failed'
      this.#clearTurnTaskContext(turnId)
      // A failure of the transport comes before the `exit` event, and only
      // that event can say why the agent died: let it report first.
      if (!(error instanceof acp.RequestError)) {
        await Promise.race([
          this.#exited,
          delay(EXIT_GRACE_MS, undefined, { ref: false })
        ])
      }
      if (!this.#isClosed() && this.#error === null) {
        this.#emit({
          type: 'error',
          message: this.#redact(errorMessage(error))
        })
      }
    } finally {
      // Save outstanding permission cancellations before closing the journal response.
      this.#journalEvents.flush(
        this.#turnCancelled
          ? 'cancelled'
          : outcome === 'failed'
            ? 'failed'
            : undefined
      )
      this.#cancelPendingPermissions()
      const turnUsage = this.#usageMeter.finish(usage, modelUsage)
      this.#turnUsage = turnUsage ?? null
      this.#emit({ type: 'turn-usage', usage: this.#turnUsage })
      const journalTurn = this.#journalTurn
      this.#journalTurn = undefined
      if (journalTurn && !this.kind) {
        try {
          this.#options.onTurnComplete?.(
            journalTurn,
            this.#turnCancelled ? 'cancelled' : outcome,
            this.journalContext,
            turnUsage
          )
        } catch (error) {
          this.#options.onJournalError?.(error)
        }
      }
      this.#journalContext = undefined
      this.#clearTurnTaskContext(turnId)
      // The ready event schedules the next wake, so the queue must be correct before it.
      if (outcome === 'failed') onFailed?.()
      if (this.#status === 'busy') {
        this.#setStatus('ready')
      }
    }
  }

  #clearTurnTaskContext(turnId: string): void {
    if (this.#turnTaskContext?.turnId === turnId) {
      this.#turnTaskContext = undefined
    }
  }

  /** A method, so TypeScript does not keep a stale narrowing across an `await`. */
  #isClosed(): boolean {
    return this.#status === 'closed'
  }

  async cancel(): Promise<void> {
    if (this.#status !== 'busy' || !this.#connection || !this.#acpSessionId) {
      return
    }
    // Only a cancelled turn pauses delivery: an idle chat has nothing to stop.
    if (this.busVisible && this.canUseTools) this.setBusWakeState(true)
    this.#turnCancelled = true
    // Stop inheritance immediately; the agent may take time to finish cancellation.
    this.#turnTaskContext = undefined
    try {
      await this.#connection.agent.notify(acp.methods.agent.session.cancel, {
        sessionId: this.#acpSessionId
      })
    } catch (error) {
      // The connection closed since the check above: the turn is over anyway.
      if (!this.#isClosed()) {
        throw new AgentSessionError(this.#redact(errorMessage(error)), {
          cause: error
        })
      }
    }
  }

  /**
   * Returns false when no such request is pending (already answered or
   * cancelled). Throws when `optionId` is not one the agent offered.
   */
  answerPermission(requestId: string, optionId: string | undefined): boolean {
    const pending = this.#pendingPermissions.get(requestId)
    if (!pending) {
      return false
    }
    if (
      optionId !== undefined &&
      !pending.request.options.some(option => option.optionId === optionId)
    ) {
      throw new AgentConfigError(`Unknown option "${optionId}"`)
    }
    pending.resolve(
      optionId === undefined
        ? { outcome: { outcome: 'cancelled' } }
        : { outcome: { outcome: 'selected', optionId } }
    )
    return true
  }

  /**
   * Switches the server answering the agent's permission requests itself (see
   * `autoApproveChoice`), requests already waiting included. Only local pi chats start
   * with this setting enabled (ADR 0143).
   */
  setAutoApprove(enabled: boolean): void {
    this.assertWritable()
    if (this.#status === 'closed') {
      throw new AgentSessionStateError('The session is closed')
    }
    if (enabled && this.#options.permissionPolicy) {
      throw new AgentSessionStateError(
        'This session uses a fixed permission policy.'
      )
    }
    this.#applyAutoApprove(enabled)
  }

  #applyAutoApprove(enabled: boolean): void {
    if (this.#autoApprove === enabled) {
      return
    }
    this.#autoApprove = enabled
    this.#emit({ type: 'auto-approve', enabled })
    if (!enabled) {
      return
    }
    // Resolving removes the entry being visited, which Map iteration allows.
    for (const pending of this.#pendingPermissions.values()) {
      const response = this.#autoApprovePermission(pending.request)
      if (response) {
        pending.resolve(response)
      }
    }
  }

  #autoApprovePermission(request: {
    options: readonly AgentPermissionOption[]
    title: string
  }): RequestPermissionResponse | undefined {
    const choice = autoApproveChoice(request.options)
    if (!choice) {
      return undefined
    }
    this.#emit({ type: 'auto-approved', title: request.title })
    return { outcome: { outcome: 'selected', optionId: choice.optionId } }
  }

  #requestPermission(
    params: RequestPermissionRequest
  ): Promise<RequestPermissionResponse> {
    // Requests belong to a turn; one arriving outside it has nobody to answer it.
    if (this.#status !== 'busy') {
      return Promise.resolve({ outcome: { outcome: 'cancelled' } })
    }
    if (this.#options.permissionPolicy) {
      return Promise.resolve(this.#policyPermission(params))
    }
    const requestId = randomUUID()
    const request = mapPermissionRequest(requestId, params)
    if (this.#autoApprove && autoApproveChoice(request.options)) {
      this.#captureJournalEvent(request)
      const response = this.#autoApprovePermission(request)
      if (response) {
        this.#captureJournalEvent({
          type: 'permission_answer',
          requestId,
          ...response
        })
        return Promise.resolve(response)
      }
    }
    return new Promise(resolve => {
      this.#pendingPermissions.set(requestId, {
        request,
        resolve: response => {
          this.#pendingPermissions.delete(requestId)
          this.#captureJournalEvent({
            type: 'permission_answer',
            requestId,
            ...response
          })
          this.#emit({ type: 'permission-resolved', requestId })
          resolve(response)
        }
      })
      this.#emit(request)
    })
  }

  #policyPermission(
    params: RequestPermissionRequest
  ): RequestPermissionResponse {
    const previous = this.#permissionToolCalls.get(params.toolCall.toolCallId)
    this.#permissionToolCalls.delete(params.toolCall.toolCallId)
    let decision = {
      allow: false,
      reason: 'Permission policy could not verify this action.'
    }
    try {
      decision = this.#options.permissionPolicy!(params, previous)
    } catch {
      // Policy failures must not create a manual prompt or grant an action.
    }
    const choice = decision.allow
      ? params.options.find(option => option.kind === 'allow_once')
      : undefined
    if (choice) {
      this.#emit({ type: 'auto-approved', title: decision.reason })
      return { outcome: { outcome: 'selected', optionId: choice.optionId } }
    }
    this.#emit({
      type: 'tool',
      toolCallId: params.toolCall.toolCallId,
      title: 'Validation permission denied',
      status: 'failed',
      output: decision.allow
        ? 'Permission policy requires an allow_once option.'
        : decision.reason
    })
    const reject = params.options.find(option => option.kind === 'reject_once')
    return reject
      ? { outcome: { outcome: 'selected', optionId: reject.optionId } }
      : { outcome: { outcome: 'cancelled' } }
  }

  #onUpdate(update: Parameters<typeof mapSessionUpdate>[0]): void {
    if (this.#closing) return
    // Agents may speak outside a turn — pi greets with its version and skill
    // list right after session/new. That is noise in a chat transcript.
    if (
      this.#status !== 'busy' &&
      update.sessionUpdate === 'agent_message_chunk'
    ) {
      return
    }
    if (
      this.#options.permissionPolicy &&
      this.#status === 'busy' &&
      (update.sessionUpdate === 'tool_call' ||
        update.sessionUpdate === 'tool_call_update')
    ) {
      if (update.status === 'completed' || update.status === 'failed') {
        this.#permissionToolCalls.delete(update.toolCallId)
      } else {
        const previous = this.#permissionToolCalls.get(update.toolCallId)
        this.#permissionToolCalls.set(update.toolCallId, {
          ...previous,
          ...update
        })
        if (this.#permissionToolCalls.size > MAX_PERMISSION_TOOL_CALLS) {
          this.#permissionToolCalls.delete(
            this.#permissionToolCalls.keys().next().value!
          )
        }
      }
    }
    if (
      (update.sessionUpdate === 'tool_call' ||
        update.sessionUpdate === 'tool_call_update') &&
      update.rawInput !== undefined
    ) {
      this.#captureJournalEvent({
        type: 'tool_input',
        toolCallId: update.toolCallId,
        input: update.rawInput
      })
    }
    if (
      (update.sessionUpdate === 'tool_call' ||
        update.sessionUpdate === 'tool_call_update') &&
      update.rawOutput !== undefined
    ) {
      this.#captureJournalEvent({
        type: 'tool_result',
        toolCallId: update.toolCallId,
        output: update.rawOutput
      })
    }
    const event = mapSessionUpdate(update)
    if (event?.type === 'usage') {
      this.#usageMeter.observe(event)
      const { type: _type, ...usage } = event
      this.#usage = usage
    }
    if (event?.type === 'config') {
      // Keep `#config` current: `setConfig` checks values against it.
      this.#setConfig(event.options)
    } else if (event?.type === 'commands') {
      this.#setCommands(event.commands)
    } else if (event) {
      this.#emit(event)
    }
  }

  /**
   * Buffered events newer than `afterId`. `gap` means the buffer no longer
   * reaches back to `afterId`: the client missed events for good and should
   * rebuild this chat from what is left.
   */
  replay(afterId: number): { envelopes: AgentChatEnvelope[]; gap: boolean } {
    return {
      envelopes: this.#buffer.filter(envelope => envelope.id > afterId),
      gap: afterId > 0 && this.#evictedId > afterId
    }
  }

  /** Delivers live events (no replay — see `replay`). Returns an unsubscribe function. */
  onEvent(listener: AgentEventListener): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  #captureJournalEvent(event: unknown, eventId?: number): void {
    if (!this.#journalTurn || this.kind) return
    const incomplete = this.#turnCancelled
      ? 'cancelled'
      : isRecord(event) && event.type === 'error'
        ? 'failed'
        : undefined
    this.#journalEvents.push(
      event,
      eventId ?? this.#options.nextEventId?.() ?? ++this.#ownEventId,
      incomplete
    )
  }

  #writeJournalEvent(event: unknown, eventId: number): void {
    if (!this.#journalTurn || this.kind) return
    try {
      this.#options.onJournalEvent?.(
        this.#journalTurn,
        eventId,
        event,
        text => this.#redact(text),
        journalProvenance(this.#journalContext ?? this.journalProvenance)
      )
    } catch (error) {
      this.#options.onJournalError?.(error)
    }
  }

  #emit(event: AgentChatEvent): void {
    if (
      this.#journalContext &&
      event.type === 'message' &&
      event.role === 'agent'
    ) {
      const context = this.#journalContext
      const text = context.response + event.text
      context.response = truncateUtf8Text(text, MAX_JOURNAL_CONTEXT_BYTES)
      context.responseTruncated ||=
        Buffer.byteLength(text) > MAX_JOURNAL_CONTEXT_BYTES
    }

    const id = this.#options.nextEventId?.() ?? ++this.#ownEventId
    if (
      [
        'message',
        'tool',
        'permission',
        'permission-resolved',
        'auto-approved',
        'plan',
        'error',
        'stop'
      ].includes(event.type)
    ) {
      this.#captureJournalEvent(event, id)
    }
    const envelope: AgentChatEnvelope = { id, at: Date.now(), event }
    if (event.type === 'ui') {
      this.#uiBytes += Buffer.byteLength(JSON.stringify(event))
    }
    this.#buffer.push(envelope)
    const limit = this.#options.bufferLimit ?? MAX_BUFFERED_EVENTS
    if (this.#buffer.length > limit) {
      const dropped = this.#buffer.splice(0, this.#buffer.length - limit)
      for (const e of dropped) {
        if (e.event.type === 'ui') {
          this.#uiBytes -= Buffer.byteLength(JSON.stringify(e.event))
        }
      }
      this.#evictedId = dropped.at(-1)?.id ?? this.#evictedId
    }
    for (const listener of this.#listeners) {
      listener(envelope)
    }
  }

  #setStatus(status: AgentSessionStatus, error?: string): void {
    if (this.#status === status) {
      return
    }
    this.#status = status
    this.#emit({
      type: 'status',
      status,
      ...(error === undefined ? {} : { error })
    })
  }

  #markClosed(): void {
    if (this.#status === 'closed') {
      return
    }
    this.#turnTaskContext = undefined
    this.#setStatus('closed', this.#error ?? undefined)
    void rm(this.attachmentDir, { recursive: true, force: true }).catch(
      () => {}
    )
    // Unanswered permission requests must not leave the agent blocked forever.
    this.#cancelPendingPermissions()
  }

  #cancelPendingPermissions(): void {
    this.#permissionToolCalls.clear()
    // Each resolver removes itself from the map, which Map iteration allows.
    for (const pending of this.#pendingPermissions.values()) {
      pending.resolve({ outcome: { outcome: 'cancelled' } })
    }
  }

  #stopProcess(child = this.#child, connection = this.#connection): void {
    connection?.close()
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    child.kill()
    const timer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL')
      }
    }, AGENT_TERMINATE_TIMEOUT_MS)
    timer.unref()
    child.once('exit', () => clearTimeout(timer))
  }

  async #deleteSession(
    connection: acp.ClientConnection,
    sessionId: string
  ): Promise<void> {
    const timer = new AbortController()
    try {
      await Promise.race([
        connection.agent.request(acp.methods.agent.session.delete, {
          sessionId
        }),
        delay(SESSION_DELETE_TIMEOUT_MS, undefined, {
          signal: timer.signal,
          ref: false
        })
      ])
    } catch {
      // Deletion must not prevent process cleanup.
    } finally {
      timer.abort()
      this.#stopProcess()
    }
  }

  /**
   * Clears the chat (ADR 0163): stops the agent process and starts a new one
   * with a new ACP session in the same session object. The checks and the reset
   * are synchronous; the returned start never rejects. The id, the name, the
   * task assignment, auto-approve and the current model and level stay.
   */
  restart(): Promise<void> {
    if (this.kind !== undefined || this.#options.permissionPolicy) {
      throw new AgentSessionStateError('Only a normal chat can be cleared.')
    }
    this.assertWritable()
    if (this.#status !== 'ready') {
      throw new AgentSessionStateError(
        this.#status === 'busy'
          ? 'The chat cannot be cleared while the agent is answering.'
          : `The session is ${this.#status}`
      )
    }
    // The handoff snapshot exists only once; a clear must not drop it.
    if (this.#initialContext) {
      throw new AgentSessionStateError(
        'The chat waits for its first handoff prompt and cannot be cleared.'
      )
    }
    if (this.#userPromptPending > 0 || this.#configPending > 0) {
      throw new AgentSessionStateError(
        'The chat is processing a request. Try again later.'
      )
    }
    const { launch, restore } = this.#restartLaunch()
    const child = this.#child
    const connection = this.#connection
    const generation = ++this.#generation
    this.#stopProcess(child, connection)
    this.#child = undefined
    this.#connection = undefined
    this.#acpSessionId = undefined
    this.#supportsDelete = false
    this.#instructionDelivery = undefined
    this.#embeddedContext = false
    this.#image = false
    this.#config = []
    this.#commands = []
    this.#usageMeter.reset()
    this.#usage = null
    this.#turnUsage = null
    this.#stderrTail = ''
    this.#mcpSecrets = []
    this.#turnTaskContext = undefined
    this.busCause = undefined
    this.busChainId = randomUUID()
    // Ids stay monotonic: a client that missed the clear gets this event in the replay.
    this.#ui.clear()
    this.#uiBytes = 0
    this.#buffer = []
    this.#emit({ type: 'clear' })
    this.#setStatus('starting')
    return this.#relaunch(generation, launch, restore)
  }

  async #relaunch(
    generation: number,
    launch: AgentModelLaunch | undefined,
    restore: AgentModelLaunch | undefined
  ): Promise<void> {
    // Attachments of the old context must not reach the new agent.
    await rm(this.attachmentDir, { recursive: true, force: true }).catch(
      () => {}
    )
    await this.#launch(generation, launch, restore)
  }

  /**
   * The launch of a cleared chat. A template launch stays strict while the
   * chat still uses its model and level. Other values are restored with best
   * effort, because a new agent process can list other models.
   */
  #restartLaunch(): {
    launch?: AgentModelLaunch
    restore?: AgentModelLaunch
  } {
    const model = this.#setting(AGENT_MODEL_CATEGORY)?.currentValue
    if (typeof model !== 'string' || !model) return {}
    const level = this.#setting(AGENT_LEVEL_CATEGORY)?.currentValue
    const current: AgentModelLaunch = {
      presetId: this.presetId,
      modelId: model,
      level: typeof level === 'string' && level ? level : null
    }
    const initial = this.#options.launch
    if (
      initial &&
      initial.modelId === current.modelId &&
      initial.level === current.level
    ) {
      return { launch: initial }
    }
    return { restore: current }
  }

  /**
   * Closing during server shutdown must pass `deleteSession: false`: the
   * asynchronous ACP deletion would outlive the process and the SIGTERM from
   * `#stopProcess` would never be sent.
   */
  close(options: { deleteSession?: boolean } = {}): void {
    if (this.#closing) return
    this.#ui.clear()
    this.#closing = true
    this.#markClosed()
    if (
      options.deleteSession !== false &&
      this.#options.deleteOnClose &&
      this.#supportsDelete &&
      this.#connection &&
      this.#acpSessionId
    ) {
      void this.#deleteSession(this.#connection, this.#acpSessionId)
    } else {
      this.#stopProcess()
    }
  }
}
