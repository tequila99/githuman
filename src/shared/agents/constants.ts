/** Chats open at once (ADR 0024); the server refuses more, the UI hides "add". */
export const MAX_AGENT_SESSIONS = 8

/** Longest chat name that a user can type; a uniqueness suffix can add to it. */
export const CHAT_NAME_MAX_LENGTH = 60

/** Raw bytes per attachment; shared by the upload UI and the server. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
export const DEFAULT_FILE_SEARCH_LIMIT = 30
export const MAX_FILE_SEARCH_LIMIT = 100

/** Most slash commands kept for one chat; the agent can announce more than a UI can use. */
export const MAX_AGENT_COMMANDS = 400

/** Longest slash command name kept. A longer name is dropped, not cut: a cut name would not run. */
export const MAX_COMMAND_NAME_CHARS = 64

/** Longest slash command description kept; the popup shows one line of it. */
export const MAX_COMMAND_DESCRIPTION_CHARS = 300

/** Longest argument hint kept. */
export const MAX_COMMAND_HINT_CHARS = 120
