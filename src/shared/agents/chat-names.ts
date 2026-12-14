import { CHAT_NAME_MAX_LENGTH } from './constants.ts'

// The suffix that `uniqueChatName` adds to a taken name.
const UNIQUE_SUFFIX = /^ \(\d+\)$/

const normalize = (name: string) => name.trim().toLowerCase()

/**
 * `base` if no chat has that name yet, else `base (1)`, `base (2)`, … — the
 * first free one. Names compare without regard to case or surrounding blanks,
 * so open chats can always be told apart in the tabs and the menu.
 */
export function uniqueChatName(base: string, taken: readonly string[]): string {
  const used = new Set(taken.map(normalize))
  const wanted = base.trim()
  if (!used.has(normalize(wanted))) return wanted
  for (let n = 1; ; n++) {
    const candidate = `${wanted} (${n})`
    if (!used.has(normalize(candidate))) return candidate
  }
}

/** Whether two chat names are the same name for `uniqueChatName`. */
export function sameChatName(a: string, b: string): boolean {
  return normalize(a) === normalize(b)
}

/** The chat name that a task title gives: trimmed and cut to the name limit. */
export function taskChatName(title: string): string {
  return title.trim().slice(0, CHAT_NAME_MAX_LENGTH).trim()
}

/**
 * Whether the chat name came from the task title. A name made unique with
 * a ` (n)` suffix also counts.
 */
export function isTaskChatName(name: string, title: string): boolean {
  const wanted = normalize(taskChatName(title))
  const actual = normalize(name)
  if (wanted === '') return false
  if (actual === wanted) return true
  return (
    actual.startsWith(wanted) && UNIQUE_SUFFIX.test(actual.slice(wanted.length))
  )
}
