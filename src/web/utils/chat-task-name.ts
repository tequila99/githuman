import {
  isTaskChatName,
  sameChatName,
  taskChatName,
  uniqueChatName
} from '@/api/types'

/** The first task of a chat and its title. */
export interface ChatTask {
  id: string
  title: string
}

export type ChatNameChange =
  /** Ask the user, then rename the chat to `name`. */
  | { action: 'ask'; name: string }
  /** Rename the chat to `name` without a question. */
  | { action: 'reset'; name: string }

/**
 * What happens to the chat name when its first task changes (ADR 0163). A new
 * task gives a question. A removed task gives the service name back only when
 * the chat still has the name of that task.
 */
export function chatNameForTaskChange(input: {
  previous: ChatTask | null
  next: ChatTask | null
  currentName: string
  presetTitle: string
  /** Names of the other chats. */
  taken: readonly string[]
}): ChatNameChange | null {
  const { previous, next, currentName } = input
  if (next) {
    if (next.id === previous?.id) return null
    const name = taskChatName(next.title)
    // The chat already has the name of this task, maybe with a suffix.
    if (name === '' || isTaskChatName(currentName, next.title)) return null
    return { action: 'ask', name }
  }
  if (!previous || !isTaskChatName(currentName, previous.title)) return null
  const name = uniqueChatName(input.presetTitle, input.taken)
  return sameChatName(name, currentName) ? null : { action: 'reset', name }
}
