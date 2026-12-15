import type { ChatState } from './agent-chat'

/**
 * A permission request or a system request (ADR 0169) makes the chat wait for
 * the user. A hidden chat shows it as the attention dot of its tab.
 */
export function agentChatStatus(
  chat: Pick<ChatState, 'permissions' | 'status'>,
  hasSystemRequest = false
) {
  if (chat.permissions.length || hasSystemRequest) return 'attention'
  if (chat.status === 'closed') return 'closed'
  if (chat.status === 'busy' || chat.status === 'starting') return 'working'
  return 'idle'
}

export function aggregateAgentStatus(
  chats: ReadonlyArray<
    Pick<ChatState, 'permissions' | 'status'> & { hasSystemRequest?: boolean }
  >
) {
  const states = chats.map(chat => agentChatStatus(chat, chat.hasSystemRequest))
  if (states.includes('attention')) return 'attention'
  if (states.includes('working')) return 'working'
  return null
}
