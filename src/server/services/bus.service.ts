import { randomUUID } from 'node:crypto'
import {
  BUS_ASK_RETRY_MS,
  BUS_ASK_TIMEOUT_MS,
  BUS_HOP_LIMIT,
  BUS_NON_WAKING_TYPES,
  BUS_PING_PONG_LIMIT,
  BUS_INLINE_BODY_BYTES,
  BUS_MAX_BODY_BYTES,
  BUS_INBOX_LIMIT,
  BUS_RETENTION_MS,
  BUS_SUMMARY_CHARS
} from '../../shared/bus/constants.ts'
import type {
  BusAsk,
  BusReply,
  BusMessage,
  BusPreview,
  BusSend,
  BusStopReason
} from '../../shared/bus/types.ts'
import {
  BusAskClosedError,
  BusTimeoutError,
  BusBodyTooLargeError,
  BusInboxFullError,
  BusMessageNotFoundError,
  BusRequestConflictError,
  BusSelfMessageError,
  BusUnavailableError
} from '../errors/bus.ts'
import { truncateChars } from '../../shared/utils/truncate-chars.ts'
import { BusRepository } from '../repositories/bus.repo.ts'
import type { AgentSessionRegistry } from './agent/session-registry.ts'

// Lifecycle events that a user decision causes. Each one starts a new chain.
const USER_DECISION_EVENTS: readonly string[] = [
  'artifact-action:authorized',
  'artifact-action:revoked'
]

export function busPreview(message: BusMessage): BusPreview {
  const truncated = message.bodyBytes > BUS_INLINE_BODY_BYTES
  return {
    ...message,
    body: truncated
      ? truncateChars(message.body, BUS_SUMMARY_CHARS)
      : message.body,
    truncated,
    uri: `githuman://bus/message/${message.id}`
  }
}

export class BusService {
  #timer: ReturnType<typeof setTimeout> | undefined
  readonly #unsubscribe: () => void
  readonly repository: BusRepository
  readonly registry: AgentSessionRegistry
  readonly onSend: ((message: BusMessage) => void) | undefined
  readonly onError: ((error: unknown) => void) | undefined

  constructor(
    repository: BusRepository,
    registry: AgentSessionRegistry,
    onSend?: (message: BusMessage) => void,
    onError?: (error: unknown) => void
  ) {
    this.repository = repository
    this.registry = registry
    this.onSend = onSend
    this.onError = onError
    this.#unsubscribe = registry.subscribe(message => {
      if (
        message.type === 'event' &&
        message.envelope.event.type === 'status' &&
        message.envelope.event.status === 'closed'
      ) {
        this.markUndeliverable(message.envelope.sessionId)
      }
    })
  }

  close(): void {
    clearTimeout(this.#timer)
    this.#unsubscribe()
  }

  private assertVisible(id: string): void {
    if (!this.registry.get(id)?.busVisible) throw new BusUnavailableError()
  }
  getForUi(id: string): BusMessage {
    const message = this.repository.get(id)
    if (!message) throw new BusMessageNotFoundError()
    return message
  }
  count(id: string): number {
    return this.repository.count(id)
  }
  list(sender: string) {
    this.assertVisible(sender)
    return {
      items: this.registry
        .list()
        .filter(s => s.id !== sender && this.registry.get(s.id)?.busVisible)
        .map(s => ({
          sessionId: s.id,
          title: s.name,
          presetId: s.presetId,
          templateId: this.registry.get(s.id)?.templateId ?? null,
          status: s.status === 'busy' ? 'busy' : 'idle',
          taskIds: s.taskIds ?? [],
          pending: this.count(s.id)
        }))
    }
  }
  send(sender: string, input: BusSend) {
    return this.queue(sender, input)
  }
  private queue(
    sender: string,
    input: Omit<BusSend, 'type'> & { type: BusMessage['type'] },
    question?: {
      timeoutMs?: number
      cause?: BusMessage
      askId?: string
      deferPublish?: boolean
    }
  ) {
    if (sender !== 'system') this.assertVisible(sender)
    // A self message has no useful recipient handoff.
    if (input.sessionId === sender) throw new BusSelfMessageError()
    const bodyBytes = Buffer.byteLength(input.body, 'utf8')
    if (bodyBytes > BUS_MAX_BODY_BYTES) throw new BusBodyTooLargeError()
    const result = this.repository.transaction(() => {
      const existing = this.repository.byRequest(sender, input.requestId)
      if (existing) {
        if (
          existing.recipientSessionId !== input.sessionId ||
          existing.type !== input.type ||
          existing.body !== input.body ||
          existing.askId !== (question?.askId ?? null) ||
          (input.type === 'ask' &&
            Date.parse(existing.askExpiresAt!) -
              Date.parse(existing.createdAt) !==
              question?.timeoutMs)
        ) {
          throw new BusRequestConflictError()
        }
        return { message: existing, replayed: true }
      }
      if (sender !== 'system') this.assertVisible(input.sessionId)
      if (
        sender !== 'system' &&
        this.repository.count(input.sessionId, false) >= BUS_INBOX_LIMIT
      ) {
        throw new BusInboxFullError()
      }
      const session = this.registry.get(sender)
      const cause = question?.cause ?? session?.busCause
      const chainId =
        question?.cause?.chainId ?? session?.busChainId ?? randomUUID()
      const causeHop = cause ? this.repository.effectiveHop(cause) : 0
      // A late answer must not rewind a chain that continued after its question.
      const hop =
        (question?.cause
          ? Math.max(causeHop, this.repository.chain(chainId)?.hop ?? 0)
          : causeHop) + 1
      const now = new Date().toISOString()
      if (!BUS_NON_WAKING_TYPES.includes(input.type)) {
        const pairA = sender
        const pairB = input.sessionId
        const previous = this.repository.chain(chainId)
        let pairTurns = 1
        if (previous?.pairA === pairB && previous.pairB === pairA) {
          pairTurns = previous.pairTurns + 1
        } else if (previous?.pairA === pairA && previous.pairB === pairB) {
          pairTurns = previous.pairTurns
        }
        const reason: BusStopReason | null =
          previous?.reason ??
          (hop >= BUS_HOP_LIMIT
            ? 'hop_limit'
            : pairTurns >= BUS_PING_PONG_LIMIT
              ? 'ping_pong'
              : null)
        this.repository.saveChain(
          chainId,
          { hop, pairA, pairB, pairTurns, reason },
          now
        )
      }
      const message = this.repository.insert({
        id: randomUUID(),
        seq: 0,
        senderSessionId: sender,
        recipientSessionId: input.sessionId,
        type: input.type,
        chainId,
        causationId: cause?.id ?? null,
        hop,
        body: input.body,
        bodyBytes,
        status: 'queued',
        requestId: input.requestId,
        askExpiresAt:
          input.type === 'ask'
            ? new Date(Date.parse(now) + question!.timeoutMs!).toISOString()
            : null,
        askState: input.type === 'ask' ? 'waiting' : null,
        askId: question?.askId ?? null,
        createdAt: now,
        deliveredAt: null
      })
      // The journal fact and envelope commit together; retries cannot lose the fact.
      this.onSend?.(message)
      return { message, replayed: false }
    })
    if (!result.replayed && !question?.deferPublish) {
      this.publishQueued(result.message)
    }
    return { message: busPreview(result.message), replayed: result.replayed }
  }
  ask(sender: string, input: BusAsk) {
    const timeoutMs = input.timeoutMs ?? BUS_ASK_TIMEOUT_MS
    if (
      !Number.isInteger(timeoutMs) ||
      timeoutMs < 1 ||
      timeoutMs > BUS_ASK_TIMEOUT_MS
    ) {
      throw new BusTimeoutError()
    }
    const result = this.queue(sender, { ...input, type: 'ask' }, { timeoutMs })
    this.scheduleTimeout()
    return result
  }

  reply(sender: string, input: BusReply) {
    this.assertVisible(sender)
    this.expireAsks()
    const result = this.repository.transaction(() => {
      const existing = this.repository.byRequest(sender, input.requestId)
      const ask = this.repository.get(input.askId)
      if (!ask || ask.type !== 'ask' || ask.recipientSessionId !== sender) {
        throw new BusAskClosedError()
      }
      if (!existing && ask.askState !== 'waiting') throw new BusAskClosedError()
      // An answer read from bus.inbox_pending must not wake the recipient with the closed question later.
      this.repository.markDelivered(ask.id, new Date().toISOString())
      const queued = this.queue(
        sender,
        {
          sessionId: ask.senderSessionId,
          requestId: input.requestId,
          body: input.body,
          type: 'reply'
        },
        { cause: ask, askId: ask.id, deferPublish: true }
      )
      if (!queued.replayed) this.repository.finishAsk(ask.id, 'answered')
      return queued
    })
    if (!result.replayed) {
      this.publishQueued(this.repository.get(result.message.id)!)
    }
    this.publishAsk(input.askId)
    this.scheduleTimeout()
    return result
  }

  private publishAsk(id: string): void {
    const ask = this.repository.get(id)
    if (ask) this.publishQueued(ask)
  }

  private completeAsk(
    ask: BusMessage,
    type: 'ask_timeout' | 'recipient_closed'
  ): void {
    const result = this.repository.transaction(() => {
      this.repository.finishAsk(
        ask.id,
        type === 'ask_timeout' ? 'expired' : 'recipient_closed'
      )
      const queued = this.queue(
        'system',
        {
          sessionId: ask.senderSessionId,
          requestId: `ask:${ask.id}`,
          type,
          body: JSON.stringify({ type, askId: ask.id })
        },
        { cause: ask, askId: ask.id, deferPublish: true }
      )
      // An expired question must not wake the recipient later.
      this.repository.markMessageUndeliverable(ask.id, new Date().toISOString())
      // A closed asker never reads the notification; recovery is not the only path to this state.
      if (!this.isOpen(ask.senderSessionId)) {
        this.repository.markUndeliverable(
          ask.senderSessionId,
          new Date().toISOString()
        )
      }
      return queued
    })
    if (!result.replayed) {
      this.publishQueued(this.repository.get(result.message.id)!)
    }
    this.publishAsk(ask.id)
  }

  private expireAsks(): void {
    const now = Date.now()
    for (const ask of this.repository.openAsks()) {
      if (Date.parse(ask.askExpiresAt!) <= now) {
        this.completeAsk(ask, 'ask_timeout')
      }
    }
  }

  private scheduleTimeout(): void {
    clearTimeout(this.#timer)
    const next = this.repository.openAsks()[0]
    if (!next) return
    this.#timer = setTimeout(
      () => this.onDeadline(),
      Math.max(0, Date.parse(next.askExpiresAt!) - Date.now())
    )
    this.#timer.unref()
  }

  private onDeadline(): void {
    try {
      this.expireAsks()
      this.scheduleTimeout()
    } catch (error) {
      // An exception in a timer callback stops the server process.
      this.onError?.(error)
      this.#timer = setTimeout(() => this.onDeadline(), BUS_ASK_RETRY_MS)
      this.#timer.unref()
    }
  }

  enqueueLifecycle(
    recipient: string,
    type: string,
    id: string,
    storeId: string,
    state: string
  ): void {
    const session = this.registry.get(recipient)
    if (!session?.busVisible) return
    const body = JSON.stringify({ type, id, storeId, state })
    // A user decision starts a new chain, as a user message does (ADR 0142, decision 6).
    // Other events continue the chain of the recipient's last turn.
    // Thus the hop limit also stops automatic turns that the agent's own actions start.
    const userDecision = USER_DECISION_EVENTS.includes(type)
    const cause = userDecision ? undefined : session.busCause
    const chainId = userDecision ? randomUUID() : session.busChainId
    const hop = (cause ? this.repository.effectiveHop(cause) : 0) + 1
    const now = new Date().toISOString()
    const message = this.repository.transaction(() => {
      const previous = this.repository.chain(chainId)
      if (hop >= BUS_HOP_LIMIT && !previous?.reason) {
        this.repository.saveChain(
          chainId,
          {
            hop,
            pairA: previous?.pairA ?? null,
            pairB: previous?.pairB ?? null,
            pairTurns: previous?.pairTurns ?? 0,
            reason: 'hop_limit'
          },
          now
        )
      }
      return this.repository.insert({
        id: randomUUID(),
        seq: 0,
        senderSessionId: 'system',
        recipientSessionId: recipient,
        type: 'message',
        chainId,
        causationId: cause?.id ?? null,
        hop,
        body,
        bodyBytes: Buffer.byteLength(body),
        status: 'queued',
        requestId: randomUUID(),
        askExpiresAt: null,
        askId: null,
        createdAt: now,
        deliveredAt: null
      })
    })
    this.publishQueued(message)
  }

  private publishQueued(message: BusMessage): void {
    for (const id of [message.senderSessionId, message.recipientSessionId]) {
      this.registry
        .get(id)
        ?.publishBusEvent({ type: 'bus-message', message: busPreview(message) })
    }
    this.publishCount(message.recipientSessionId)
    this.publishCount(message.senderSessionId)
  }

  pending(id: string) {
    this.assertVisible(id)
    return { items: this.repository.pending(id).map(busPreview) }
  }
  read(sessionId: string, idOrUri: string) {
    this.assertVisible(sessionId)
    const id = idOrUri.startsWith('githuman://bus/message/')
      ? idOrUri.slice('githuman://bus/message/'.length)
      : idOrUri
    const result = this.repository.transaction(() => {
      const message = this.repository.get(id)
      if (
        !message ||
        (message.recipientSessionId !== sessionId &&
          message.senderSessionId !== sessionId)
      ) {
        throw new BusMessageNotFoundError()
      }
      if (message.recipientSessionId === sessionId) {
        this.repository.markDelivered(id, new Date().toISOString())
      }
      return this.repository.get(id)!
    })
    this.publishCount(sessionId)
    return { message: result, uri: `githuman://bus/message/${id}` }
  }
  markDelivered(id: string): void {
    const message = this.repository.get(id)
    if (!message) return
    this.repository.markDelivered(id, new Date().toISOString())
    this.publishCount(message.recipientSessionId)
  }
  markUndeliverable(id: string): void {
    for (const ask of this.repository.openAsks()) {
      if (ask.senderSessionId === id) {
        this.closeAskOfClosedSender(ask)
      } else if (ask.recipientSessionId === id) {
        this.completeAsk(ask, 'recipient_closed')
      }
    }
    this.scheduleTimeout()
    this.repository.markUndeliverable(id, new Date().toISOString())
    this.publishCount(id)
  }
  recover(): void {
    this.expireAsks()
    for (const ask of this.repository.openAsks()) {
      if (!this.isOpen(ask.senderSessionId)) {
        this.closeAskOfClosedSender(ask)
      } else if (!this.registry.get(ask.recipientSessionId)?.busVisible) {
        this.completeAsk(ask, 'recipient_closed')
      }
    }
    this.scheduleTimeout()
    this.repository.recover(
      this.registry
        .list()
        .filter(s => this.isOpen(s.id))
        .map(s => s.id),
      new Date().toISOString()
    )
    this.cleanup()
  }

  /**
   * Closes a question whose asker is closed. The recipient cannot answer it,
   * so an unread question must not start a turn of the recipient.
   */
  private closeAskOfClosedSender(ask: BusMessage): void {
    this.repository.transaction(() => {
      this.repository.finishAsk(ask.id, 'sender_closed')
      this.repository.markMessageUndeliverable(ask.id, new Date().toISOString())
    })
    this.publishAsk(ask.id)
  }

  /** A blocked handoff source is open: it can return to the bus later. */
  private isOpen(id: string): boolean {
    const session = this.registry.get(id)
    return session !== undefined && session.status !== 'closed'
  }
  cleanup(now = Date.now()): void {
    this.repository.cleanup(new Date(now - BUS_RETENTION_MS).toISOString())
  }
  publishCount(id: string): void {
    this.registry.get(id)?.publishBusEvent({
      type: 'bus-inbox',
      pending: this.count(id),
      waiting: this.repository.waitingAsks(id)
    })
  }
}
