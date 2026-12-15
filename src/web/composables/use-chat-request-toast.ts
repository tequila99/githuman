import { Notify, type QNotifyCreateOptions } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useAgentStore } from '@/stores/agent-store'

// Give people time to follow the "Go to chat" action.
const NOTICE_TIMEOUT_MS = 10000

export type Notifier = (options: QNotifyCreateOptions) => unknown

/**
 * A toast that tells that a hidden chat waits for an answer to a system
 * request (ADR 0169). A chat that the user sees now gets no toast.
 */
export function useChatRequestToast(notify: Notifier = Notify.create) {
  const agent = useAgentStore()
  const { t } = useI18n()
  return (sessionId: string) => {
    if (agent.panelOpen && agent.activeId === sessionId) return
    const name = agent.chats[sessionId]?.info.name ?? sessionId
    notify({
      message: t('agent.systemRequest.waitingToast', { name }),
      color: 'warning',
      position: 'top-right',
      timeout: NOTICE_TIMEOUT_MS,
      actions: [
        {
          label: t('agent.systemRequest.goToChat'),
          color: 'white',
          handler: () => agent.openChat(sessionId)
        }
      ]
    })
  }
}
