// Embed small bodies without another tool call.
export const BUS_INLINE_BODY_BYTES = 8192
// Bound persisted agent input.
export const BUS_MAX_BODY_BYTES = 256 * 1024
// Keep unread agent messages bounded without eviction.
export const BUS_INBOX_LIMIT = 100
// Retain completed messages for thirty days.
export const BUS_RETENTION_MS = 30 * 24 * 60 * 60 * 1000
// Keep previews short for large bodies.
export const BUS_SUMMARY_CHARS = 500
// Bound automatic turns in one chain.
export const BUS_HOP_LIMIT = 25
// Bound consecutive exchanges between two sessions.
export const BUS_PING_PONG_LIMIT = 5
// Reserve terminal types for delivery without waking in stage C.
export const BUS_MESSAGE_TYPES = [
  'message',
  'result',
  'done',
  'terminate'
] as const
// These envelope types reach the inbox but do not start a turn or count in chain guard.
export const BUS_NON_WAKING_TYPES: readonly string[] = [
  'result',
  'done',
  'terminate'
]

// Bound persisted ask deadlines and agent-selected timeouts to ten minutes.
export const BUS_ASK_TIMEOUT_MS = 10 * 60 * 1000
// Delay the next deadline check after a failure, so a broken database does not cause a busy loop.
export const BUS_ASK_RETRY_MS = 1000
// Run the bus retention cleanup once an hour.
export const BUS_CLEANUP_INTERVAL_MS = 60 * 60 * 1000
