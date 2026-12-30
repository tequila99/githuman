import type { UiEvent, UiSurfaceState } from '../../shared/a2ui/types.ts'
import type {
  BusPreview,
  AgentChatEnvelope,
  AgentCommand,
  AgentConfigOption,
  AgentContextItem,
  AgentPermissionOption,
  AgentSessionInfo,
  AgentSessionState,
  AgentSessionStatus,
  AgentStreamEnvelope,
  AgentToolDiff,
  AgentToolStatus,
  AgentUsage,
  JournalUsage
} from '@/api/types'
import { equalArrays } from '@/utils/equal-arrays'
import { isRecord } from '@/utils/guards'

export type UiChatItem = Omit<UiEvent, 'type'> & { kind: 'ui'; id: string }

/** Fields of a feed item that is not an agent UI surface. */
interface FeedItemBase {
  id: string
  /**
   * Server time of the event that started the item, in ms. Later chunks and
   * updates keep it, and a replay after a reload or reconnect restores the
   * original time. Client time is only a fallback for an envelope without it.
   */
  at: number
}

export type ChatItem =
  | UiChatItem
  | (FeedItemBase & { kind: 'bus-turn'; senders: string[] })
  | (FeedItemBase & { kind: 'bus'; message: BusPreview })
  | (FeedItemBase & {
      kind: 'user'
      text: string
      context: AgentContextItem[]
    })
  | (FeedItemBase & { kind: 'agent' | 'thought'; text: string })
  | (FeedItemBase & {
      kind: 'tool'
      title: string
      toolKind: string | undefined
      status: AgentToolStatus
      locations: string[]
      diffs: AgentToolDiff[]
      output: string | undefined
    })
  | (FeedItemBase & { kind: 'error'; text: string })
  /** A permission request the server granted by itself (auto-approve). */
  | (FeedItemBase & { kind: 'auto-approved'; title: string })

export interface PendingPermission {
  requestId: string
  toolCallId: string
  title: string
  options: AgentPermissionOption[]
  diffs: AgentToolDiff[]
}

export interface ChatState {
  uiEpoch: number
  busWaiting: number
  busPending: number
  busPaused: boolean
  busStops: NonNullable<AgentSessionState['busStops']>
  items: ChatItem[]
  permissions: PendingPermission[]
  status: AgentSessionStatus
  /** Latest context load that the agent reported. */
  usage: AgentUsage | null
  /** Usage of the last finished turn; null when the agent reported nothing. */
  turnUsage: JournalUsage | null
  /** The agent's settings (model, mode, …) as last published. */
  config: AgentConfigOption[]
  commands: AgentCommand[]
  /** The server answers the agent's permission requests itself. */
  autoApprove: boolean
  /** Sequence number of the last event applied; replays of older ones are ignored. */
  lastEventId: number
  lastStopReason: string | null
}

function toolItemId(toolCallId: string): string {
  return `tool:${toolCallId}`
}

export function createChatState(): ChatState {
  return {
    uiEpoch: 0,
    busWaiting: 0,
    busPending: 0,
    busPaused: false,
    busStops: [],
    items: [],
    permissions: [],
    status: 'starting',
    usage: null,
    turnUsage: null,
    config: [],
    commands: [],
    autoApprove: false,
    lastEventId: 0,
    lastStopReason: null
  }
}

/**
 * Folds one session event into the transcript (mutating `state`, which is
 * reactive in the store). Message chunks extend the trailing item of the same
 * role; tool events merge by `toolCallId` — only changed fields are sent.
 * Events at or below `lastEventId` are skipped so a reconnect replay can't
 * duplicate anything. A new item gets the envelope's server time; `now` is
 * only a fallback when that time is missing or unusable.
 */
export function applyEnvelope(
  state: ChatState,
  envelope: AgentChatEnvelope,
  now: number = Date.now()
): void {
  if (envelope.id <= state.lastEventId) return
  state.lastEventId = envelope.id
  const { event } = envelope
  const at = Number.isFinite(envelope.at) ? envelope.at : now
  // Prefixed: a tool call id from the agent must not equal an event id.
  const id = `ev:${envelope.id}`

  switch (event.type) {
    case 'bus-wake-state':
      state.busPaused = event.paused
      state.busStops = event.stops
      break
    case 'bus-turn':
      state.items.push({
        kind: 'bus-turn',
        id,
        at,
        senders: event.senders
      })
      break
    case 'bus-inbox':
      state.busWaiting = event.waiting ?? 0
      state.busPending = event.pending
      break
    case 'bus-message': {
      const existing = state.items.find(
        item => item.kind === 'bus' && item.message.id === event.message.id
      )
      if (existing?.kind === 'bus') {
        existing.message = event.message
      } else {
        state.items.push({ kind: 'bus', id, at, message: event.message })
      }
      break
    }
    case 'status':
      state.status = event.status
      break
    case 'config':
      state.config = event.options
      break
    case 'commands':
      state.commands = event.commands
      break
    case 'user':
      state.items.push({
        kind: 'user',
        id,
        at,
        text: event.text,
        context: event.context
      })
      break
    case 'message': {
      const last = state.items.at(-1)
      const kind = event.role
      if (last && last.kind === kind) {
        last.text += event.text
      } else {
        state.items.push({ kind, id, at, text: event.text })
      }
      break
    }
    case 'tool': {
      const existing = state.items.find(
        (item): item is Extract<ChatItem, { kind: 'tool' }> =>
          item.kind === 'tool' && item.id === toolItemId(event.toolCallId)
      )
      if (existing) {
        if (event.title) existing.title = event.title
        if (event.kind) existing.toolKind = event.kind
        if (event.status) existing.status = event.status
        if (event.locations) existing.locations = event.locations
        if (event.diffs) existing.diffs = event.diffs
        if (event.output !== undefined) existing.output = event.output
      } else {
        state.items.push({
          kind: 'tool',
          id: toolItemId(event.toolCallId),
          at,
          title: event.title ?? '',
          toolKind: event.kind,
          status: event.status ?? 'pending',
          locations: event.locations ?? [],
          diffs: event.diffs ?? [],
          output: event.output
        })
      }
      break
    }
    case 'permission':
      // The session state may already list this request (ADR 0031).
      if (!state.permissions.some(p => p.requestId === event.requestId)) {
        state.permissions.push({
          requestId: event.requestId,
          toolCallId: event.toolCallId,
          title: event.title,
          options: event.options,
          diffs: event.diffs
        })
      }
      break
    case 'permission-resolved':
      state.permissions = state.permissions.filter(
        p => p.requestId !== event.requestId
      )
      break
    case 'auto-approve':
      state.autoApprove = event.enabled
      break
    case 'auto-approved':
      state.items.push({
        kind: 'auto-approved',
        id,
        at,
        title: event.title
      })
      break
    case 'usage': {
      const { type: _type, ...usage } = event
      state.usage = usage
      break
    }
    case 'turn-usage':
      state.turnUsage = event.usage
      break
    case 'stop':
      state.lastStopReason = event.stopReason
      break
    case 'error':
      state.items.push({ kind: 'error', id, at, text: event.message })
      break
    case 'plan':
      // Not shown in the MVP.
      break
    case 'ui': {
      const index = state.items.findIndex(
        item => item.kind === 'ui' && item.surfaceId === event.surfaceId
      )
      const existing = state.items[index]
      if (existing?.kind === 'ui' && existing.revision >= event.revision) break
      const { type: _type, ...surface } = event
      const item: UiChatItem = event.deleted
        ? {
            kind: 'ui',
            id: `ui:${event.surfaceId}`,
            surfaceId: event.surfaceId,
            revision: event.revision,
            deleted: true
          }
        : { ...surface, kind: 'ui', id: `ui:${event.surfaceId}` }
      if (existing) {
        state.items.splice(index, 1, item)
      } else {
        state.items.push(item)
      }
      break
    }
    case 'clear':
      // A new agent context starts (ADR 0163). Auto-approve and the inbox stay.
      state.uiEpoch++
      state.items = []
      state.permissions = []
      state.config = []
      state.commands = []
      state.usage = null
      state.turnUsage = null
      state.lastStopReason = null
      state.status = 'starting'
      break
  }
}

/**
 * Sets what the server says the chat is now. Events that follow in the replay
 * only repeat or refine it, so the chat ends up in the same state either way.
 */
export function applySessionState(
  state: ChatState,
  session: AgentSessionState
): void {
  state.busWaiting = session.busWaiting ?? 0
  state.busPending = session.busPending ?? 0
  state.busPaused = session.busPaused ?? false
  state.busStops = session.busStops ?? []
  state.status = session.status
  state.autoApprove = session.autoApprove
  state.config = session.config
  state.commands = session.commands ?? []
  state.usage = session.usage ?? null
  state.turnUsage = session.turnUsage ?? null
  state.permissions = session.permissions.map(
    ({ requestId, toolCallId, title, options, diffs }) => ({
      requestId,
      toolCallId,
      title,
      options,
      diffs
    })
  )
}

export function reconcileUiSurfaces(
  state: ChatState,
  surfaces: UiSurfaceState[]
): void {
  const live = new Set(surfaces.map(surface => surface.surfaceId))
  state.items = state.items.filter(
    item => item.kind !== 'ui' || item.deleted || live.has(item.surfaceId)
  )
  for (const surface of surfaces) {
    const index = state.items.findIndex(
      item => item.kind === 'ui' && item.surfaceId === surface.surfaceId
    )
    const current = state.items[index]
    // A live event can be newer than this snapshot. Never roll back to an older revision.
    if (
      current?.kind === 'ui' &&
      (current.revision > surface.revision ||
        (!current.deleted && current.revision === surface.revision))
    ) {
      continue
    }
    const item: UiChatItem = {
      ...surface,
      kind: 'ui',
      id: `ui:${surface.surfaceId}`
    }
    if (index < 0) {
      state.items.push(item)
    } else {
      state.items.splice(index, 1, item)
    }
  }
}

export function uiUpdatePlan(
  previous: UiChatItem | undefined,
  next: UiChatItem
): 'ignore' | 'delta' | 'snapshot' {
  if (previous && previous.revision >= next.revision) return 'ignore'
  return previous &&
    !previous.deleted &&
    next.revision === previous.revision + 1 &&
    next.messages?.length &&
    !next.messages.some(
      message => isRecord(message) && 'createSurface' in message
    )
    ? 'delta'
    : 'snapshot'
}

/** Parses the `data` of the shared stream's `state` event; null for anything else. */
export function parseSessionState(data: string): AgentSessionState | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch {
    return null
  }
  if (
    isRecord(parsed) &&
    typeof parsed.sessionId === 'string' &&
    typeof parsed.status === 'string' &&
    typeof parsed.autoApprove === 'boolean' &&
    Array.isArray(parsed.config) &&
    Array.isArray(parsed.permissions)
  ) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- shape checked above; payload comes from our own server (via unknown: a record has no overlap with the state type)
    return parsed as unknown as AgentSessionState
  }
  return null
}

export function contextKey(item: AgentContextItem): string {
  if (item.kind === 'artifact') {
    return JSON.stringify([item.kind, item.storeId, item.artifactId])
  }
  if (item.kind === 'note') {
    return JSON.stringify([item.kind, item.storageId, item.noteId])
  }
  return JSON.stringify(item)
}

/** `base` plus the items of `extra` it does not have yet, in order. */
export function mergeContext(
  base: readonly AgentContextItem[],
  extra: readonly AgentContextItem[]
): AgentContextItem[] {
  const seen = new Set<string>()
  const merged: AgentContextItem[] = []
  for (const item of [...base, ...extra]) {
    const key = contextKey(item)
    if (!seen.has(key)) {
      seen.add(key)
      merged.push(item)
    }
  }
  return merged
}

/** A chat and everything the UI keeps about it. */
export interface AgentChatEntry {
  /** The server's view; the transcript's own state lives in `chat`. */
  info: AgentSessionInfo
  chat: ChatState
  /** Context attached to the next message. */
  pendingContext: AgentContextItem[]
  error: string | null
  /** Files changed after a review was sent to the agent — its line numbers may be off. */
  reviewStale: boolean
  /** The server is asked to end the chat; guards against a second close. */
  closing: boolean
  /** Registration order; lets a session-list snapshot tell stale from new. */
  seq: number
}

/** Whether the user can clear the chat now; the server checks the same (ADR 0163). */
export function canClearChat(entry: AgentChatEntry): boolean {
  const { info, chat } = entry
  return (
    info.kind === undefined &&
    chat.status === 'ready' &&
    chat.permissions.length === 0 &&
    !info.blockedBySessionId &&
    !info.reserved &&
    !info.hasInitialContext &&
    !entry.closing
  )
}

/** True when the transcript contains a prompt that carried a review. */
export function hasReviewContext(items: readonly ChatItem[]): boolean {
  return items.some(
    item => item.kind === 'user' && item.context.some(c => c.kind === 'review')
  )
}

/** Parses the `data` of the shared stream's `agent` event; null for anything else. */
export function parseStreamEnvelope(data: string): AgentStreamEnvelope | null {
  const envelope = parseEnvelope(data)
  if (!envelope) return null
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- parseEnvelope vetted the shape; sessionId is checked below
  const { sessionId } = envelope as Partial<AgentStreamEnvelope>
  return typeof sessionId === 'string' && sessionId !== ''
    ? { ...envelope, sessionId }
    : null
}

/** Parses an SSE `data` payload; null for anything that isn't an envelope. */
export function parseEnvelope(data: string): AgentChatEnvelope | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch {
    return null
  }
  if (
    isRecord(parsed) &&
    typeof parsed.id === 'number' &&
    typeof parsed.at === 'number' &&
    Number.isFinite(parsed.at) &&
    isRecord(parsed.event) &&
    typeof parsed.event.type === 'string'
  ) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- shape checked above; payload comes from our own server (via unknown: a record has no overlap with the envelope type)
    return parsed as unknown as AgentChatEnvelope
  }
  return null
}

/**
 * True when two snapshots of one session hold the same data. It compares every
 * key, so a field added later cannot escape the check.
 */
export function sameSessionInfo(
  a: AgentSessionInfo,
  b: AgentSessionInfo
): boolean {
  const left: Record<string, unknown> = { ...a }
  const right: Record<string, unknown> = { ...b }
  const keys = new Set([...Object.keys(left), ...Object.keys(right)])
  for (const key of keys) {
    const x = left[key]
    const y = right[key]
    const same =
      Array.isArray(x) && Array.isArray(y) ? equalArrays(x, y) : Object.is(x, y)
    if (!same) {
      return false
    }
  }
  return true
}
