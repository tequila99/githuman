import { RequestError } from '@agentclientprotocol/sdk'
import { PiTurnUsage } from './turn-usage.ts'
import { piFailureReason } from './errors.ts'
import { promptToPiMessage } from './vendor/prompt.ts'
import { randomUUID } from 'node:crypto'
import type {
  StopReason,
  ContentBlock,
  McpServer,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionUpdate
} from '@agentclientprotocol/sdk'
import { McpRegistry } from './mcp.ts'
import { PiProcess } from './process.ts'
import type { PiProfile } from './compatibility.ts'
import type { ControlFrame } from './control.ts'
import { BRIDGE_TIMEOUT_MS, MAX_PENDING_CALLS } from './control.ts'
import { isFiniteNumber, isRecord } from '../../../shared/utils/guards.ts'
import { mapPiCommands } from './commands.ts'

// Stop a silent runtime without limiting the duration of active turns.
const TURN_IDLE_TIMEOUT_MS = 300000

// The pi price catalog is in US dollars.
const PI_COST_CURRENCY = 'USD'

// Statistics are optional, so they must not delay the end of a turn for long.
const STATS_TIMEOUT_MS = 2000

function isPositiveCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

interface Callbacks {
  update: (sessionId: string, update: SessionUpdate) => Promise<void>
  permission: (
    request: RequestPermissionRequest,
    signal: AbortSignal
  ) => Promise<RequestPermissionResponse>
  failure: (error: Error) => void
}

export class PiSession {
  readonly id = randomUUID()
  readonly registry = new McpRegistry()
  readonly process = new PiProcess()
  #generation = 0
  #turn?: AbortController
  #seen = new Set<string>()
  #pending = 0
  #ready = false
  #closed = false
  #cancelled = false
  #stopReason: StopReason = 'end_turn'
  #agentStarted = false
  #usage = new PiTurnUsage()
  /** Session cost at the end of the last turn. It never decreases. */
  #sessionCost = 0
  #thinking: string[] = []
  #completion?: { resolve: () => void; reject: (error: Error) => void }
  #idleTimer?: ReturnType<typeof setTimeout>
  #failureReason?: string
  #activeTools = new Set<string>()
  #begun?: () => void
  #models: { id: string; provider: string; name: string }[] = []
  #state: Record<string, unknown> = {}
  readonly profile: PiProfile
  readonly callbacks: Callbacks
  constructor(profile: PiProfile, callbacks: Callbacks) {
    this.profile = profile
    this.callbacks = callbacks
    const failure = (error?: Error) => this.fail(error)
    this.process.onFailure = failure
    this.registry.onFailure = failure
    this.process.onControl = frame => {
      if (
        frame.type === 'begun' &&
        frame.generation === this.#generation &&
        this.#begun
      ) {
        this.#begun()
        this.#begun = undefined
      } else if (frame.type === 'call') {
        void this.call(frame).catch(failure)
      } else {
        failure()
      }
    }
    this.process.onEvent = event => {
      void this.event(event).catch(failure)
    }
  }

  async start(cwd: string, servers: McpServer[]): Promise<void> {
    try {
      await this.registry.connect(servers)
      if (this.#closed) throw new Error('Pi bridge closed during discovery')
      await this.process.start(cwd, this.profile, {
        tools: this.registry.tools,
        // The registry already holds the initialize instructions of every MCP server.
        instructions: this.registry.instructions
      })
      this.#state = await this.process.request('get_state')
      if (!isRecord(this.#state.model)) {
        throw new Error(
          'Pi bridge requires a configured model and authorization in the installed pi'
        )
      }
      const available = await this.process.request('get_available_models')
      if (!Array.isArray(available.models)) {
        throw new Error('Pi runtime did not return its model catalog')
      }
      this.#models = available.models.filter(isRecord).flatMap(model =>
        typeof model.id === 'string' && typeof model.provider === 'string'
          ? [
              {
                id: model.id,
                provider: model.provider,
                name: typeof model.name === 'string' ? model.name : model.id
              }
            ]
          : []
      )
      await this.refreshThinking()
      this.#ready = true
    } catch (error) {
      this.close()
      throw error
    }
  }

  /**
   * Tells the client which slash commands pi has. Best effort: a pi without
   * `get_commands` or a closed bridge leaves the list as it is. The validator
   * refuses slash commands, so it gets no list.
   */
  async announceCommands(): Promise<void> {
    if (this.profile === 'validator' || !this.#ready || this.#closed) return
    try {
      const data = await this.process.request('get_commands')
      if (this.#closed) return
      await this.callbacks.update(this.id, {
        sessionUpdate: 'available_commands_update',
        availableCommands: mapPiCommands(data)
      })
    } catch {
      // Autocomplete is optional; typed commands still reach pi.
    }
  }

  assertSession(id: string): void {
    if (this.#ready && !this.#closed && id === this.id) return
    if (id === this.id && this.#failureReason !== undefined) {
      throw RequestError.internalError(undefined, this.#failureReason)
    }
    throw RequestError.invalidParams(
      undefined,
      'Unknown or unavailable pi session'
    )
  }

  get config(): SessionConfigOption[] {
    const model = this.#state.model
    const options: SessionConfigOption[] = [
      {
        type: 'select',
        id: 'thought_level',
        category: 'thought_level',
        name: 'Thinking',
        currentValue: String(this.#state.thinkingLevel),
        options: this.#thinking.map(value => ({ value, name: value }))
      }
    ]
    if (!isRecord(model) || !this.#models.length) return options
    return [
      ...options,
      {
        type: 'select',
        id: 'model',
        category: 'model',
        name: 'Model',
        currentValue: `${String(model.provider)}/${String(model.id)}`,
        options: this.#models.map(value => ({
          value: `${value.provider}/${value.id}`,
          name: value.name
        }))
      }
    ]
  }

  async setConfig(id: string, value: string): Promise<void> {
    if (this.#turn) {
      throw new Error('Pi setting is unavailable')
    }
    if (id === 'thought_level' && this.#thinking.includes(value)) {
      await this.process.request('set_thinking_level', { level: value })
      this.#state = await this.process.request('get_state')
      return
    }
    if (id !== 'model') throw new Error('Unknown pi setting')
    const model = this.#models.find(
      candidate => `${candidate.provider}/${candidate.id}` === value
    )
    if (!model) throw new Error('Unknown pi model')
    await this.process.request('set_model', {
      provider: model.provider,
      modelId: model.id
    })
    this.#state = await this.process.request('get_state')
    await this.refreshThinking()
  }

  private async refreshThinking(): Promise<void> {
    const thinking = await this.process.request('get_available_thinking_levels')
    if (
      !Array.isArray(thinking.levels) ||
      !thinking.levels.every(value => typeof value === 'string')
    ) {
      throw new Error('Pi thinking levels unavailable')
    }
    this.#thinking = thinking.levels
  }

  async prompt(blocks: ContentBlock[]) {
    if (this.#turn || !this.#ready || this.#closed) {
      throw new Error('Pi session is not ready for a prompt')
    }
    const { message, images } = promptToPiMessage(blocks)
    if (this.profile === 'validator' && message.trimStart().startsWith('/')) {
      throw new Error('Validator slash commands are unavailable')
    }
    if (/^\s*\/reload(?:\s|$)/.test(message)) {
      throw new Error('Pi bridge reload requires a new chat')
    }
    const turn = new AbortController()
    this.#turn = turn
    this.#generation++
    this.#cancelled = false
    this.#agentStarted = false
    this.#usage = new PiTurnUsage()
    this.#stopReason = 'end_turn'
    this.#seen.clear()
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.#begun = undefined
          reject(new Error('Pi turn control acknowledgement timed out'))
        }, BRIDGE_TIMEOUT_MS)
        this.#begun = () => {
          clearTimeout(timer)
          resolve()
        }
        this.process.send('begin', { generation: this.#generation })
      })
      if (turn.signal.aborted) return { stopReason: 'cancelled' as const }
      const completion = new Promise<void>((resolve, reject) => {
        this.#completion = { resolve, reject }
      })
      completion.catch(() => {})
      this.refreshIdleDeadline()
      try {
        await this.process.request('prompt', { message, images })
        if (message.trimStart().startsWith('/') && !this.#agentStarted) {
          this.#completion?.resolve()
        }
        await completion
      } finally {
        clearTimeout(this.#idleTimer)
        this.#idleTimer = undefined
        this.#completion = undefined
        await this.finishUsage()
      }
      const usage = this.#usage.result()
      return {
        stopReason: this.#cancelled ? ('cancelled' as const) : this.#stopReason,
        ...(usage ? { usage } : {})
      }
    } catch (error) {
      if (this.#cancelled) {
        const usage = this.#usage.result()
        return { stopReason: 'cancelled' as const, ...(usage ? { usage } : {}) }
      }
      throw error
    } finally {
      turn.abort()
      this.#turn = undefined
      this.#seen.clear()
      this.#activeTools.clear()
    }
  }

  /**
   * Reports the final cost before the prompt response ends the turn. Only the pi
   * statistics include compactions; the message costs are the fallback.
   */
  private async finishUsage(): Promise<void> {
    const { cost } = this.#usage
    let total = cost === undefined ? undefined : this.#sessionCost + cost
    let load: unknown
    try {
      const stats = await this.process.request(
        'get_session_stats',
        {},
        STATS_TIMEOUT_MS
      )
      if (isFiniteNumber(stats.cost) && stats.cost >= 0) {
        // Stale statistics must not erase the cost of completed calls.
        total = Math.max(total ?? this.#sessionCost, stats.cost)
      }
      // Do not attribute a previous context to an empty or aborted turn.
      if (
        this.#usage.contextTokens !== undefined ||
        (total !== undefined && total > this.#sessionCost)
      ) {
        load = stats.contextUsage
      }
    } catch {
      // A closed or slow pi leaves the sum of message costs.
    }
    if (total !== undefined) this.#sessionCost = total
    await this.reportUsage(total, load)
  }

  private async reportUsage(
    total: number | undefined,
    load?: unknown
  ): Promise<void> {
    const model = this.#state.model
    let size = isRecord(model) ? model.contextWindow : undefined
    let contextTokens = this.#usage.contextTokens
    if (
      isRecord(load) &&
      isPositiveCount(load.tokens) &&
      isPositiveCount(load.contextWindow)
    ) {
      contextTokens = load.tokens
      size = load.contextWindow
    }
    // ACP requires both context values, so a cost alone cannot be sent.
    if (this.#closed || contextTokens === undefined || !isPositiveCount(size)) {
      return
    }
    try {
      await this.callbacks.update(this.id, {
        sessionUpdate: 'usage_update',
        used: contextTokens,
        size,
        ...(total === undefined
          ? {}
          : { cost: { amount: total, currency: PI_COST_CURRENCY } })
      })
    } catch {
      // Usage is informational; a failed report must not change the turn result.
    }
  }

  async cancel(): Promise<void> {
    if (!this.#turn) return
    this.#cancelled = true
    this.#turn.abort()
    this.process.send('cancel', { generation: this.#generation })
    await this.process.request('abort')
  }

  private async call(frame: ControlFrame): Promise<void> {
    const turn = this.#turn
    if (
      !turn ||
      turn.signal.aborted ||
      frame.generation !== this.#generation ||
      typeof frame.id !== 'string' ||
      typeof frame.name !== 'string' ||
      this.#seen.has(frame.id) ||
      this.#seen.size >= 10000 ||
      this.#pending >= MAX_PENDING_CALLS
    ) {
      throw new Error('Invalid, repeated or stale pi call')
    }
    this.refreshIdleDeadline()
    this.#seen.add(frame.id)
    this.#pending++
    const generation = this.#generation
    const id = frame.id
    let result: unknown
    try {
      const snapshot = this.registry.snapshot(frame.name, frame.arguments)
      const signal = AbortSignal.any([
        turn.signal,
        AbortSignal.timeout(BRIDGE_TIMEOUT_MS)
      ])
      const permissionRequest = this.callbacks.permission(
        {
          sessionId: this.id,
          toolCall: {
            toolCallId: id,
            title: snapshot.descriptor.name,
            name: snapshot.descriptor.name,
            kind: 'execute',
            rawInput: structuredClone(snapshot.arguments),
            _meta: {
              githumanPi: {
                server: snapshot.descriptor.server,
                tool: snapshot.descriptor.originalName,
                registryGeneration: 1
              }
            }
          },
          options: [
            { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
            {
              optionId: 'reject_once',
              name: 'Reject once',
              kind: 'reject_once'
            }
          ]
        },
        signal
      )
      let abortPermission: (() => void) | undefined
      let permission: RequestPermissionResponse
      try {
        permission = await Promise.race([
          permissionRequest,
          new Promise<never>((_resolve, reject) => {
            abortPermission = () =>
              reject(
                new Error('Pi permission deadline exceeded or call cancelled')
              )
            if (signal.aborted) {
              abortPermission()
            } else {
              signal.addEventListener('abort', abortPermission, { once: true })
            }
          })
        ])
      } finally {
        if (abortPermission) {
          signal.removeEventListener('abort', abortPermission)
        }
      }
      if (
        signal.aborted ||
        turn !== this.#turn ||
        generation !== this.#generation ||
        permission.outcome.outcome !== 'selected' ||
        permission.outcome.optionId !== 'allow_once'
      ) {
        throw new Error('Pi MCP permission denied or cancelled')
      }
      result = await this.registry.call(frame.name, snapshot.arguments, signal)
    } catch {
      result = {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'Pi MCP call failed, was denied, or was cancelled.'
          }
        ]
      }
    } finally {
      this.#pending--
    }
    if (
      !this.#closed &&
      turn === this.#turn &&
      !turn.signal.aborted &&
      generation === this.#generation
    ) {
      this.refreshIdleDeadline()
      this.process.send('result', { id, generation, result })
    }
  }

  private async event(event: Record<string, unknown>): Promise<void> {
    if (!this.#turn || this.#closed) return
    this.refreshIdleDeadline()
    if (event.type === 'agent_start') this.#agentStarted = true
    if (event.type === 'message_end' && isRecord(event.message)) {
      this.#usage.add(event.message)
      const { cost } = this.#usage
      // A crash later in this turn must not lose the usage of finished calls.
      if (event.message.role === 'assistant') {
        void this.reportUsage(
          cost === undefined ? undefined : this.#sessionCost + cost
        )
      }
      if (event.message.stopReason === 'length') this.#stopReason = 'max_tokens'
      if (event.message.stopReason === 'refusal') this.#stopReason = 'refusal'
    }
    if (event.type === 'agent_end') {
      this.#completion?.resolve()
      return
    }
    if (
      event.type === 'message_end' &&
      isRecord(event.message) &&
      event.message.stopReason === 'error'
    ) {
      this.#completion?.reject(
        new Error(piFailureReason(event.message.errorMessage))
      )
      return
    }
    if (this.#turn.signal.aborted) return
    let update: SessionUpdate | undefined
    if (
      event.type === 'message_update' &&
      isRecord(event.assistantMessageEvent)
    ) {
      const delta = event.assistantMessageEvent
      if (
        (delta.type === 'text_delta' || delta.type === 'thinking_delta') &&
        typeof delta.delta === 'string'
      ) {
        update = {
          sessionUpdate:
            delta.type === 'text_delta'
              ? 'agent_message_chunk'
              : 'agent_thought_chunk',
          content: { type: 'text', text: delta.delta }
        }
      }
    } else if (
      event.type === 'tool_execution_start' &&
      typeof event.toolCallId === 'string'
    ) {
      this.#activeTools.add(event.toolCallId)
      update = {
        sessionUpdate: 'tool_call',
        toolCallId: event.toolCallId,
        title: String(event.toolName),
        name: String(event.toolName),
        rawInput: event.args,
        status: 'in_progress',
        kind: 'execute'
      }
    } else if (
      event.type === 'tool_execution_end' &&
      typeof event.toolCallId === 'string'
    ) {
      this.#activeTools.delete(event.toolCallId)
      const result = event.result
      const content =
        isRecord(result) && Array.isArray(result.content)
          ? result.content.filter(isRecord).flatMap(block =>
              block.type === 'text' && typeof block.text === 'string'
                ? [
                    {
                      type: 'content' as const,
                      content: { type: 'text' as const, text: block.text }
                    }
                  ]
                : []
            )
          : []
      update = {
        sessionUpdate: 'tool_call_update',
        toolCallId: event.toolCallId,
        status: event.isError ? 'failed' : 'completed',
        content
      }
    }
    if (update) await this.callbacks.update(this.id, update)
  }

  private refreshIdleDeadline(): void {
    if (!this.#completion || this.#closed) return
    clearTimeout(this.#idleTimer)
    this.#idleTimer = setTimeout(() => {
      // A native pi tool (e.g. bash) can run silently for a long time.
      if (this.#activeTools.size > 0) {
        this.refreshIdleDeadline()
        return
      }
      this.fail(
        new Error(
          'Pi turn inactivity timeout exceeded (300 seconds); start a new chat'
        )
      )
    }, TURN_IDLE_TIMEOUT_MS)
  }

  private fail(error = new Error('Pi bridge runtime or MCP failed')): void {
    if (this.#closed) return
    const wasReady = this.#ready
    this.#failureReason = error.message
    this.close(error.message)
    if (wasReady) this.callbacks.failure(error)
  }

  close(reason = 'Pi session closed'): void {
    if (this.#closed) return
    this.#closed = true
    clearTimeout(this.#idleTimer)
    this.#idleTimer = undefined
    this.#activeTools.clear()
    this.#turn?.abort()
    this.#completion?.reject(new Error(reason))
    this.process.close(reason)
    void this.registry.close()
  }
}
