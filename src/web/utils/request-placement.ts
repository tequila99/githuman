export type RequestPlacement = 'chat' | 'global' | 'hold'

interface PlacementState {
  enabled: boolean
  chatsLoaded: boolean
  chats: Record<string, unknown>
}

/**
 * Where a request of a chat is shown (ADR 0169). `chat`: in the chat that
 * started it. `hold`: nowhere yet, because the list of chats is not loaded.
 * `global`: in the dialog or toast of the page. A request of a closed chat is
 * `global` or `hold` as `absent` says; a validator request dies with its chat,
 * so it must not open a dialog that ends with a conflict.
 */
export function requestPlacement(
  state: PlacementState,
  sessionId: string | null,
  absent: 'global' | 'hold'
): RequestPlacement {
  if (sessionId === null || !state.enabled) return 'global'
  if (!state.chatsLoaded) return 'hold'
  return sessionId in state.chats ? 'chat' : absent
}
