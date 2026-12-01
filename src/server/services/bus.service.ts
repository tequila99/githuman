import { randomUUID } from 'node:crypto'
import {
  BUS_HOP_LIMIT,
  BUS_PING_PONG_LIMIT,
  BUS_INLINE_BODY_BYTES,
  BUS_MAX_BODY_BYTES,
  BUS_INBOX_LIMIT,
  BUS_RETENTION_MS,
  BUS_SUMMARY_CHARS
} from '../../shared/bus/constants.ts'
import type {
  BusMessage,
  BusPreview,
  BusSend,
  BusStopReason
} from '../../shared/bus/types.ts'
import {
  BusBodyTooLargeError,
  BusInboxFullError,
  BusMessageNotFoundError,
  BusRequestConflictError,
  BusSelfMessageError,
  BusUnavailableError
} from '../errors/bus.ts'
import { BusRepository } from '../repositories/bus.repo.ts'
import type { AgentSessionRegistry } from './agent/session-registry.ts'

export function busPreview(message: BusMessage): BusPreview {
  const truncated = message.bodyBytes > BUS_INLINE_BODY_BYTES
  return {
    ...message,
    body: truncated
      ? Array.from(message.body).slice(0, BUS_SUMMARY_CHARS).join('')
      : message.body,
    truncated,
    uri: `githuman://bus/message/${message.id}`
  }
}

export class BusService {
  readonly #unsubscribe: () => void
  readonly repository: BusRepository
  readonly registry: AgentSessionRegistry
  readonly onSend: ((message: BusMessage) => void) | undefined

  constructor(
    repository: BusRepository,
    registry: AgentSessionRegistry,
    onSend?: (message: BusMessage) => void
  ) {
    this.repository = repository
    this.registry = registry
    this.onSend = onSend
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
          status: s.status === 'busy' ? 'busy' : 'idle',
          taskIds: s.taskIds ?? [],
          pending: this.count(s.id)
        }))
    }
  }
  send(sender: string, input: BusSend) {
    this.assertVisible(sender)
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
          existing.body !== input.body
        ) {
          throw new BusRequestConflictError()
        }
        return { message: existing, replayed: true }
      }
      this.assertVisible(input.sessionId)
      if (this.repository.count(input.sessionId, false) >= BUS_INBOX_LIMIT) {
        throw new BusInboxFullError()
      }
      const session = this.registry.get(sender)
      const cause = session?.busCause
      const chainId = session?.busChainId ?? randomUUID()
      const hop = (cause ? this.repository.effectiveHop(cause) : 0) + 1
      const now = new Date().toISOString()
      if (input.type === 'message') {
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
        askExpiresAt: null,
        askId: null,
        createdAt: now,
        deliveredAt: null
      })
      // The journal fact and envelope commit together; retries cannot lose the fact.
      this.onSend?.(message)
      return { message, replayed: false }
    })
    if (!result.replayed) {
      this.publishQueued(result.message)
    }
    return { message: busPreview(result.message), replayed: result.replayed }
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
    // The event continues the chain of the recipient's last turn.
    // Thus the hop limit also stops automatic turns that the agent's own actions start.
    const cause = session.busCause
    const chainId = session.busChainId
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
    this.repository.markUndeliverable(id, new Date().toISOString())
    this.publishCount(id)
  }
  recover(): void {
    this.repository.recover(
      this.registry
        .list()
        .filter(s => this.registry.get(s.id)?.busVisible)
        .map(s => s.id),
      new Date().toISOString()
    )
    this.cleanup()
  }
  cleanup(now = Date.now()): void {
    this.repository.cleanup(new Date(now - BUS_RETENTION_MS).toISOString())
  }
  publishCount(id: string): void {
    this.registry
      .get(id)
      ?.publishBusEvent({ type: 'bus-inbox', pending: this.count(id) })
  }
}
