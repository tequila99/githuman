import type { BusChainStop, BusPreview } from '../bus/types.ts'
import type { JournalUsage } from '../task-journal/types.ts'
import type { Static } from '@sinclair/typebox'
import type {
  CreateSessionBody,
  ContextItem,
  PromptBody,
  AutoApproveBody,
  RenameSessionBody,
  ChainStopBody,
  ConfigBody,
  PermissionBody,
  AgentPresetInfoSchema,
  AgentTurnUsageSchema,
  AgentSessionStatusSchema,
  AgentSessionKindSchema,
  AgentSessionInfoSchema,
  AgentFileSearchResponseSchema
} from './schemas.ts'

/** An ACP agent the user can start a chat session with (see `server/config/agents.ts`). */
export type AgentPresetInfo = Static<typeof AgentPresetInfoSchema>

export type AgentSessionStatus = Static<typeof AgentSessionStatusSchema>

export type AgentSessionKind = Static<typeof AgentSessionKindSchema>

export type AgentSessionInfo = Static<typeof AgentSessionInfoSchema>

export type CreateAgentSessionRequest = Static<typeof CreateSessionBody>

/**
 * Context the user attaches to a prompt. `diff` is the live working-tree
 * diff (optionally one file); `file` is a path inside the repository, handed
 * to the agent as a link it reads itself; `review` is the review rendered as
 * markdown with its comments; `attachment` is a file from the user's machine
 * (uploaded or a pasted image), base64 in `data` — images go to the agent as
 * images, anything else as an embedded file.
 */
export type AgentContextItem = Static<typeof ContextItem>

export type AgentPromptRequest = Static<typeof PromptBody>

export interface AgentToolDiff {
  path: string
  oldText: string | null
  newText: string
  /** The server cut `oldText` or `newText`: the diff shows only the start of the file. */
  truncated?: true
}

/** The states of an ACP tool call (`ToolCallStatus`); the list lets code check a string at run time. */
export const AGENT_TOOL_STATUSES = [
  'pending',
  'in_progress',
  'completed',
  'failed'
] as const

export type AgentToolStatus = (typeof AGENT_TOOL_STATUSES)[number]

/** The status if `value` names one, else `undefined`: ACP statuses arrive as plain strings. */
export function toAgentToolStatus(
  value: string | null | undefined
): AgentToolStatus | undefined {
  return AGENT_TOOL_STATUSES.find(status => status === value)
}

export interface AgentPermissionOption {
  optionId: string
  name: string
  kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always'
}

/**
 * One event of a chat session's SSE stream. Message and tool events are
 * incremental: clients concatenate `message` chunks and merge `tool` events
 * by `toolCallId` (only fields that changed are present on updates).
 */
export type AgentChatEvent =
  | import('../a2ui/types.ts').UiEvent
  | { type: 'bus-message'; message: BusPreview }
  | { type: 'bus-inbox'; pending: number; waiting?: number }
  | { type: 'bus-wake-state'; paused: boolean; stops: BusChainStop[] }
  | { type: 'bus-turn'; senders: string[] }
  | { type: 'status'; status: AgentSessionStatus; error?: string }
  /** The full, current set of settings; each event replaces the previous one. */
  | { type: 'config'; options: AgentConfigOption[] }
  /** The full, current list of slash commands; each event replaces the previous one. */
  | { type: 'commands'; commands: AgentCommand[] }
  /** What the user sent. Part of the stream so a reloaded page or a second tab rebuilds the whole transcript. */
  | { type: 'user'; text: string; context: AgentContextItem[] }
  | { type: 'message'; role: 'agent' | 'thought'; text: string }
  | {
      type: 'tool'
      toolCallId: string
      title?: string
      kind?: string
      status?: AgentToolStatus
      locations?: string[]
      diffs?: AgentToolDiff[]
      output?: string
    }
  | {
      type: 'permission'
      requestId: string
      toolCallId: string
      title: string
      options: AgentPermissionOption[]
      diffs: AgentToolDiff[]
    }
  | { type: 'permission-resolved'; requestId: string }
  /** The auto-approve switch changed (ADR 0024). */
  | { type: 'auto-approve'; enabled: boolean }
  /** A permission request the server granted by itself — kept in the transcript for audit. */
  | { type: 'auto-approved'; title: string }
  | { type: 'plan'; entries: { content: string; status: string }[] }
  /** `cost` is the running total of the agent session, in `currency`. */
  | ({ type: 'usage' } & AgentUsage)
  /** Ends every turn. Null when the agent reported no usage for it. */
  | { type: 'turn-usage'; usage: JournalUsage | null }
  | { type: 'stop'; stopReason: string; usage?: AgentTurnUsage }
  | { type: 'error'; message: string }
  /** The chat was cleared: drop the transcript, a new agent context starts (ADR 0163). */
  | { type: 'clear' }

/** Context load now, and the running cost of the agent session. */
export interface AgentUsage {
  used: number
  size: number
  cost?: number
  currency?: string
}

/** Billing counters reported by the adapter, distinct from context occupancy. */
export type AgentTurnUsage = Static<typeof AgentTurnUsageSchema>

/** A permission request as the stream carries it. */
export type AgentPermissionRequest = Extract<
  AgentChatEvent,
  { type: 'permission' }
>

/**
 * What a chat is now. Events carry the same facts, but a client that joins
 * late or misses events cannot rebuild them from a buffer that dropped the
 * old ones. The stream sends this before it replays events (ADR 0031).
 */
export interface AgentSessionState {
  uiSurfaces: import('../a2ui/types.ts').UiSurfaceState[]
  busWaiting?: number
  busPending?: number
  busPaused?: boolean
  busStops?: BusChainStop[]
  sessionId: string
  status: AgentSessionStatus
  autoApprove: boolean
  config: AgentConfigOption[]
  /** Slash commands of the agent. Absent in states of older servers. */
  commands?: AgentCommand[]
  /** Latest context load. Null until the agent reports one. */
  usage?: AgentUsage | null
  /** Usage of the last finished turn. Null when the agent reported nothing. */
  turnUsage?: JournalUsage | null
  /** Requests still waiting for an answer. */
  permissions: AgentPermissionRequest[]
}

/**
 * One event of a chat session. `id` comes from a counter shared by all
 * sessions, so it is strictly increasing within a session and one
 * `Last-Event-ID` serves the single stream that carries every chat.
 */
export interface AgentChatEnvelope {
  id: number
  /** Server wall-clock time when the event was recorded, in ms since the epoch. */
  at: number
  event: AgentChatEvent
}

/** SSE `data` of the `agent` event on `GET /api/agent/events` (its `id` is the SSE `id`). */
export interface AgentStreamEnvelope extends AgentChatEnvelope {
  sessionId: string
}

export type AgentSetAutoApproveRequest = Static<typeof AutoApproveBody>
export type RenameAgentSessionRequest = Static<typeof RenameSessionBody>
export type AgentChainStopRequest = Static<typeof ChainStopBody>

export type AgentFileSearchResponse = Static<
  typeof AgentFileSearchResponseSchema
>

/**
 * A per-session setting the agent exposes (ACP `configOptions`): usually
 * `model`, `mode` and `thought_level`. Select options of grouped lists are
 * flattened — each option carries its group's name.
 */
export interface AgentConfigOption {
  id: string
  name: string
  /** ACP semantic category — 'model' | 'mode' | 'thought_level' | agent-specific. */
  category?: string
  description?: string
  type: 'select' | 'boolean'
  currentValue: string | boolean
  /** Only for `select`. */
  options?: AgentConfigChoice[]
}

/**
 * A slash command that the agent announces (ACP `available_commands_update`).
 * The agent sends the strings: show them as plain text only.
 */
export interface AgentCommand {
  /** Name without the leading slash. */
  name: string
  description: string
  /** Hint for the arguments (ACP `input.hint`). */
  hint?: string
}

export interface AgentConfigChoice {
  value: string
  name: string
  description?: string
  group?: string
}

export type AgentSetConfigRequest = Static<typeof ConfigBody>

export type AgentPermissionAnswer = Static<typeof PermissionBody>

export interface AgentPreset {
  id: string
  title: string
  /** Launcher binary, looked up in PATH (never a shell string). */
  command: string
  args: string[]
  /** Extra binary the adapter shells out to; its absence makes the preset unavailable. */
  requires?: string
  autoApprovesEdits: boolean
  env?: Record<string, string>
}
