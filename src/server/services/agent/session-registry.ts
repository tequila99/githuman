import { randomBytes } from 'node:crypto'
import {
  ARTIFACT_MCP_SERVER_NAME,
  ARTIFACT_AGENT_BEARER_PATTERN,
  ARTIFACT_AGENT_KEY_BYTES,
  ARTIFACT_AGENT_KEY_ENV,
  ARTIFACT_AGENT_URL_ENV
} from '../../../shared/artifacts/mcp-constants.ts'
import { fileURLToPath } from 'node:url'
import { sha256Hex } from '../../utils/hash.ts'
import { ForbiddenError } from '../../errors/http.ts'
import type { DeviceConnections } from '../device-connections.ts'
import {
  AgentConfigError,
  AgentSessionError,
  AgentSessionStateError,
  UnknownAgentPresetError,
  TooManyAgentSessionsError
} from '../../errors/agents.ts'
import type { CapabilityProbe } from '../agent-capabilities.service.ts'
import { MAX_AGENT_SESSIONS } from '../../../shared/agents/constants.ts'
import { WIKI_MAX_LIBRARIANS } from '../../../shared/wiki/constants.ts'
import {
  type AgentPreset,
  type AgentPresetInfo,
  type AgentConfigOption,
  type AgentSessionKind,
  type AgentSessionState,
  type AgentSessionInfo,
  type AgentStreamEnvelope
} from '../../../shared/agents/types.ts'
import { uniqueChatName } from '../../../shared/agents/chat-names.ts'
import {
  AgentSession,
  type AgentPermissionPolicy,
  type AgentSessionOptions
} from './agent-session.ts'
import { isLocalPiLaunch } from '../../adapters/pi-acp/launch.ts'
import { describePreset } from '../../config/agents.ts'
import type { AgentLimitsService } from './agent-limits.service.ts'
import type {
  AgentLaunch,
  AgentModelLaunch
} from '../../../shared/agent-templates/types.ts'

/** What the registry's single stream carries (ADR 0024). */
export type AgentStreamMessage =
  | { type: 'event'; envelope: AgentStreamEnvelope }
  /** The client missed events of this session for good and must rebuild it. */
  | { type: 'gap'; sessionId: string }
  /** What a session is now. Comes before the replayed events (ADR 0031). */
  | { type: 'state'; state: AgentSessionState }
  /** A session was opened or closed: re-read the list. */
  | { type: 'sessions' }
  | { type: 'artifact-actions' }

export type AgentStreamListener = (message: AgentStreamMessage) => void

export interface AgentSessionRegistry {
  authenticateArtifactKey: (
    authorization: string | undefined
  ) => string | undefined
  trackArtifactRequest: (sessionId: string, close: () => void) => () => void
  notifyTasksChanged: () => void
  notifyArtifactActionsChanged?: () => void
  listPresets: () => AgentPresetInfo[]
  /** Whether create() can start one more chat, evicting a retired validator if needed. */
  hasFreeSlot: () => boolean
  /**
   * Whether the client sees this session. `isClientMessage()` drops the
   * messages of other sessions; `subscribe()` still delivers them to server
   * code.
   */
  isListed: (sessionId: string) => boolean
  /**
   * Whether the client stream carries the message. The stream route filters
   * through this method instead of passing `isListed` around as a detached
   * reference.
   */
  isClientMessage: (message: AgentStreamMessage) => boolean
  /**
   * Registers a session and starts its agent in the background: the session is
   * `starting` until the handshake is done, and `closed` (with `error`) if it fails.
   */
  create: (
    presetId: string,
    reviewId: string | null,
    name?: string,
    deviceId?: string,
    permissionPolicy?: AgentPermissionPolicy,
    kind?: AgentSessionKind,
    /** Model and level that the session applies before `ready` (ADR 0136). */
    launch?: AgentModelLaunch | AgentLaunch
  ) => AgentSession
  /**
   * Starts an agent only to read its settings. The session is not listed,
   * gets no tools and does not use a chat slot. The caller must close it.
   */
  openProbe: (presetId: string) => Promise<CapabilityProbe>
  get: (id: string) => AgentSession | undefined
  list: () => AgentSessionInfo[]
  close: (id: string) => boolean
  /**
   * Gives a normal chat a new name, made unique among the other sessions.
   * Undefined when there is no such session.
   */
  rename: (id: string, name: string) => AgentSessionInfo | undefined
  /**
   * Clears a normal chat (ADR 0163): revokes its artifact key and starts a new
   * agent process. False when there is no such session.
   */
  clear: (id: string) => boolean
  /**
   * Marks a finished session that stays open for inspection and revokes its
   * artifact key. A new session takes its slot: the registry closes the oldest
   * retired session first.
   */
  retire: (id: string) => void
  closeAll: () => void
  /**
   * Replays what every session buffered after `afterId` (oldest first), then
   * delivers live messages. Returns an unsubscribe function.
   */
  subscribe: (listener: AgentStreamListener, afterId?: number) => () => void
}

// Session kinds that the chat list and the client stream never show (ADR 0158).
// A validator stays listed, because `--debug-validation` keeps its window open.
const UNLISTED_SESSION_KINDS: readonly AgentSessionKind[] = ['wiki']

/** Tells whether the client sees sessions of this kind in the list and in the stream. */
export function isListedKind(kind: AgentSessionKind | undefined): boolean {
  return kind === undefined || !UNLISTED_SESSION_KINDS.includes(kind)
}

/**
 * Tells whether the client stream carries the message. Messages of a session
 * that the client does not list would only make it re-read the list (ADR 0158).
 */
function isClientMessage(
  isListed: (sessionId: string) => boolean,
  message: AgentStreamMessage
): boolean {
  switch (message.type) {
    case 'event':
      return isListed(message.envelope.sessionId)
    case 'gap':
      return isListed(message.sessionId)
    case 'state':
      return isListed(message.state.sessionId)
    default:
      return true
  }
}

export function startsWithAutoApprove(
  preset: AgentPreset,
  permissionPolicy?: AgentPermissionPolicy,
  kind?: AgentSessionKind
): boolean {
  // Require a normal chat even if a future session kind has no policy.
  return isLocalPiLaunch(preset) && !permissionPolicy && kind === undefined
}

export function createSessionRegistry(options: {
  presets: readonly AgentPreset[]
  repositoryPath: string
  /** Per-session event buffer size (tests shrink it to provoke gaps). */
  bufferLimit?: number
  taskIds?: (sessionId: string) => string[]
  taskAssignment?: (sessionId: string) => { version: number; taskIds: string[] }
  artifactUrl?: () => string | undefined
  connections?: DeviceConnections
  onJournalEvent?: AgentSessionOptions['onJournalEvent']
  onTurnComplete?: AgentSessionOptions['onTurnComplete']
  onJournalError?: (error: unknown) => void
  onMissingInstructionChannel?: AgentSessionOptions['onMissingInstructionChannel']
  /** Called with the settings of every session of a preset, when they change. Must not throw. */
  onConfig?: (presetId: string, options: AgentConfigOption[]) => void
  /** Called after a chat clear; revokes what the old agent context requested. */
  onSessionCleared?: (sessionId: string) => void
  /** Follows the sessions of every kind; probe sessions are not reported. */
  limits?: Pick<
    AgentLimitsService,
    'sessionOpened' | 'sessionClosed' | 'turnEnded'
  >
}): AgentSessionRegistry {
  const sessions = new Map<string, AgentSession>()
  // Probe sessions are outside `sessions`, so shutdown closes them from here.
  const probes = new Set<AgentSession>()
  const unsubscribeSession = new Map<string, () => void>()
  // Finished sessions kept open for inspection; a new session may replace them.
  const retired = new Set<string>()
  const listeners = new Set<AgentStreamListener>()
  const keys = new Map<string, string>()
  const sessionKeys = new Map<string, string>()
  const deviceReleases = new Map<string, () => void>()
  const requests = new Map<string, Set<() => void>>()
  let lastEventId = 0

  // A chat clear revokes the key, but the device binding stays.
  function revokeKey(id: string): void {
    const key = sessionKeys.get(id)
    if (key) keys.delete(key)
    sessionKeys.delete(id)
    for (const close of requests.get(id) ?? []) close()
    requests.delete(id)
  }

  function revoke(id: string): void {
    revokeKey(id)
    deviceReleases.get(id)?.()
    deviceReleases.delete(id)
  }

  function listedInfo(session: AgentSession): AgentSessionInfo {
    return {
      ...session.info(),
      ...(retired.has(session.id) ? { retired: true } : {})
    }
  }

  function mcpServers(id: string) {
    const url = options.artifactUrl?.()
    if (!url) return []
    if (sessions.get(id)?.status === 'closed') {
      throw new ForbiddenError('Agent session is closed.')
    }
    // One live key per session: a second call replaces the first.
    const previous = sessionKeys.get(id)
    if (previous) keys.delete(previous)
    const key = randomBytes(ARTIFACT_AGENT_KEY_BYTES).toString('hex')
    const hash = sha256Hex(key)
    keys.set(hash, id)
    sessionKeys.set(id, hash)
    const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
    return [
      {
        name: ARTIFACT_MCP_SERVER_NAME,
        command: process.execPath,
        args: [
          fileURLToPath(
            new URL(`../../../cli/index.${extension}`, import.meta.url)
          ),
          'mcp',
          '--stdio',
          ...(sessions.get(id)?.allowsUi ? ['--enable-ui'] : [])
        ],
        env: [
          { name: ARTIFACT_AGENT_URL_ENV, value: url },
          { name: ARTIFACT_AGENT_KEY_ENV, value: key }
        ]
      }
    ]
  }

  function broadcast(message: AgentStreamMessage): void {
    for (const listener of listeners) {
      listener(message)
    }
  }

  /** The list changes for the client only when the session is listed. */
  function broadcastSessions(kind: AgentSessionKind | undefined): void {
    if (isListedKind(kind)) {
      broadcast({ type: 'sessions' })
    }
  }

  function drop(id: string): void {
    revoke(id)
    unsubscribeSession.get(id)?.()
    unsubscribeSession.delete(id)
    sessions.delete(id)
    retired.delete(id)
  }

  function releaseSource(targetId: string): void {
    for (const session of sessions.values()) {
      if (session.blockedBySessionId === targetId) {
        session.setBlockedBy(undefined)
      }
    }
  }

  function closeSession(id: string): boolean {
    const session = sessions.get(id)
    if (!session) {
      return false
    }
    // `drop()` removes the session, so the kind is read first.
    const { kind } = session
    session.close()
    releaseSource(id)
    drop(id)
    broadcastSessions(kind)
    return true
  }

  function closeAll(): void {
    // Server shutdown: skip the asynchronous ACP session deletion and stop
    // the child processes synchronously, before the server process exits.
    for (const probe of probes) {
      probe.close({ deleteSession: false })
    }
    probes.clear()
    for (const session of sessions.values()) {
      session.close({ deleteSession: false })
    }
    for (const id of sessions.keys()) {
      drop(id)
    }
  }

  const isListed = (id: string) => {
    const session = sessions.get(id)
    return session !== undefined && isListedKind(session.kind)
  }

  return {
    authenticateArtifactKey(authorization) {
      options.connections?.recheck()
      if (
        !authorization ||
        !ARTIFACT_AGENT_BEARER_PATTERN.test(authorization)
      ) {
        return undefined
      }
      const id = keys.get(sha256Hex(authorization.slice(7)))
      if (!id || !sessions.get(id)?.canUseTools) return undefined
      return id
    },
    trackArtifactRequest(id, close) {
      let pending = requests.get(id)
      if (!pending) {
        pending = new Set()
        requests.set(id, pending)
      }
      pending.add(close)
      let released = false
      // A response fires both finish and close, so the second call must do nothing.
      return () => {
        if (released) return
        released = true
        pending.delete(close)
        if (pending.size === 0 && requests.get(id) === pending) {
          requests.delete(id)
        }
      }
    },
    notifyTasksChanged: () => broadcast({ type: 'sessions' }),
    notifyArtifactActionsChanged: () => broadcast({ type: 'artifact-actions' }),
    listPresets: () => options.presets.map(describePreset),
    hasFreeSlot: () =>
      [...sessions.values()].filter(session => isListedKind(session.kind))
        .length < MAX_AGENT_SESSIONS || retired.size > 0,
    isListed,
    isClientMessage: message => isClientMessage(isListed, message),
    create(presetId, reviewId, name, deviceId, permissionPolicy, kind, launch) {
      const preset = options.presets.find(p => p.id === presetId)
      if (!preset) {
        throw new UnknownAgentPresetError(`Unknown agent "${presetId}"`)
      }
      // Wiki sessions have their own bound and never take a chat slot (ADR 0151).
      if (kind === 'wiki') {
        const librarians = [...sessions.values()].filter(
          session => session.kind === 'wiki'
        ).length
        if (librarians >= WIKI_MAX_LIBRARIANS) {
          throw new TooManyAgentSessionsError(
            `At most ${WIKI_MAX_LIBRARIANS} wiki sessions can be open at once`
          )
        }
      } else {
        const chats = [...sessions.values()].filter(session =>
          isListedKind(session.kind)
        ).length
        if (chats >= MAX_AGENT_SESSIONS) {
          // A Set keeps insertion order, so the first retired session is the oldest.
          const [oldest] = retired
          if (oldest !== undefined) {
            closeSession(oldest)
          }
        }
        if (
          [...sessions.values()].filter(session => isListedKind(session.kind))
            .length >= MAX_AGENT_SESSIONS
        ) {
          throw new TooManyAgentSessionsError(
            `At most ${MAX_AGENT_SESSIONS} chats can be open at once`
          )
        }
      }
      const session = new AgentSession({
        preset,
        onJournalEvent: options.onJournalEvent,
        onTurnComplete: options.onTurnComplete,
        onJournalError: options.onJournalError,
        onMissingInstructionChannel: options.onMissingInstructionChannel,
        onAccessChanged: () => broadcastSessions(kind),
        permissionPolicy,
        deleteOnClose: kind === 'validation' || kind === 'wiki',
        autoApprove: startsWithAutoApprove(preset, permissionPolicy, kind),
        mcpServers,
        // Open chats are told apart by name: a taken one gets "(1)", "(2)", …
        name: uniqueChatName(
          name?.trim() || preset.title,
          [...sessions.values()].map(s => s.name)
        ),
        cwd: options.repositoryPath,
        reviewId,
        ...(kind === undefined ? {} : { kind }),
        ...(launch === undefined ? {} : { launch }),
        ...(options.taskIds ? { taskIds: options.taskIds } : {}),
        ...(options.taskAssignment
          ? { taskAssignment: options.taskAssignment }
          : {}),
        nextEventId: () => ++lastEventId,
        ...(options.bufferLimit === undefined
          ? {}
          : { bufferLimit: options.bufferLimit })
      })
      sessions.set(session.id, session)
      options.limits?.sessionOpened(preset, session.id)
      // Whether a turn of this session is in flight, from its status events.
      let busy = false
      unsubscribeSession.set(
        session.id,
        session.onEvent(envelope => {
          const closed =
            envelope.event.type === 'status' &&
            envelope.event.status === 'closed'
          if (closed) {
            revoke(session.id)
            // A chat that closes mid-turn reports no `turn-usage`: the
            // listener is gone before the interrupted turn emits it. Only
            // that close spent a part of the limit and needs a check.
            if (busy) {
              options.limits?.turnEnded(preset.id)
            }
            options.limits?.sessionClosed(preset.id, session.id)
          } else if (envelope.event.type === 'status') {
            busy = envelope.event.status === 'busy'
          }
          // A failed turn matters too: the limit can be the reason.
          if (envelope.event.type === 'turn-usage') {
            options.limits?.turnEnded(preset.id)
          }
          if (envelope.event.type === 'config') {
            options.onConfig?.(preset.id, envelope.event.options)
          }
          broadcast({
            type: 'event',
            envelope: { ...envelope, sessionId: session.id }
          })
          if (closed) {
            // Restoring the source can emit an event with a higher ID.
            releaseSource(session.id)
            broadcastSessions(kind)
          }
        })
      )
      if (deviceId !== undefined) {
        const release = options.connections?.trackDevice(deviceId, () =>
          session.close()
        )
        if (!release) {
          session.close()
          return session
        }
        deviceReleases.set(session.id, release)
      }
      broadcastSessions(kind)
      void session.start()
      return session
    },
    async openProbe(presetId) {
      const preset = options.presets.find(p => p.id === presetId)
      if (!preset) {
        throw new UnknownAgentPresetError(`Unknown agent "${presetId}"`)
      }
      if (!describePreset(preset).available) {
        throw new AgentSessionStateError(
          `The agent "${preset.title}" is not available on this machine.`
        )
      }
      const session = new AgentSession({
        preset,
        name: preset.title,
        deleteOnClose: true,
        cwd: options.repositoryPath
      })
      probes.add(session)
      const close = () => {
        probes.delete(session)
        session.close()
      }
      await session.start()
      if (session.status === 'closed') {
        close()
        throw new AgentSessionError(
          session.info().error ?? 'The agent stopped before it was ready.'
        )
      }
      return {
        config: () => session.state().config,
        setConfig: (configId, value) => session.setConfig(configId, value),
        close
      }
    },
    get: id => sessions.get(id),
    list: () =>
      [...sessions.values()]
        // Librarians belong to operations, not to the chat list (ADR 0151).
        .filter(session => isListedKind(session.kind))
        .map(listedInfo),
    close: closeSession,
    rename(id, name) {
      const session = sessions.get(id)
      if (!session) return undefined
      if (session.kind !== undefined) {
        throw new AgentSessionStateError('Only a normal chat can be renamed.')
      }
      const wanted = name.trim()
      if (wanted === '') {
        throw new AgentConfigError('The chat name must not be blank.')
      }
      const unique = uniqueChatName(
        wanted,
        [...sessions.values()].filter(s => s.id !== id).map(s => s.name)
      )
      if (unique !== session.name) {
        session.setName(unique)
        broadcastSessions(session.kind)
      }
      return listedInfo(session)
    },
    clear(id) {
      const session = sessions.get(id)
      if (!session) return false
      // `restart` checks the state before it changes anything.
      const started = session.restart()
      // The new agent gets a new key in its handshake.
      revokeKey(id)
      options.onSessionCleared?.(id)
      broadcastSessions(session.kind)
      void started
      return true
    },
    retire(id) {
      if (sessions.has(id)) {
        retired.add(id)
        // A retired validator stays open for inspection, but its key must stop working.
        revoke(id)
        broadcastSessions(sessions.get(id)?.kind)
      }
    },
    closeAll,
    subscribe(listener, afterId = 0) {
      const replays = [...sessions.values()].map(session => ({
        sessionId: session.id,
        ...session.replay(afterId)
      }))
      for (const { sessionId, gap } of replays) {
        if (gap) {
          listener({ type: 'gap', sessionId })
        }
        // The buffer starts late for a new client or after a gap, so it may
        // lack the events that set the status, settings and open requests.
        if (gap || afterId === 0) {
          const state = sessions.get(sessionId)?.state()
          if (state) {
            listener({ type: 'state', state })
          }
        }
      }
      replays
        .flatMap(({ sessionId, envelopes }) =>
          envelopes.map(envelope => ({ ...envelope, sessionId }))
        )
        .sort((a, b) => a.id - b.id)
        .forEach(envelope => listener({ type: 'event', envelope }))
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}
