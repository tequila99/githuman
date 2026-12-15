import { watch } from 'vue'
import { Notify, type QNotifyCreateOptions } from 'quasar'
import { useI18n } from 'vue-i18n'
import type { WikiOperation } from '@/api/types'
import { useAgentStore } from '@/stores/agent-store'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import {
  useChatRequestToast,
  type Notifier
} from '@/composables/use-chat-request-toast'
import { requestPlacement } from '@/utils/request-placement'
import {
  isTerminalOperationState,
  needsDecision
} from '../../../shared/wiki/operation-state'

// Give people time to follow the report action.
const NOTICE_TIMEOUT_MS = 10000

// Translation group of the terminal toasts of each operation kind.
const NOTICE_GROUPS: Record<WikiOperation['kind'], string> = {
  ingest: 'wiki.ingest',
  route: 'wiki.ingest',
  lint: 'wiki.lint',
  query: 'wiki.query',
  save_answer: 'wiki.answer'
}

/** The step that waits for the user after the model finished its work. */
function waitingStep(operation: WikiOperation): string | null {
  if (needsDecision(operation)) return operation.state
  return operation.kind === 'query' && operation.answer ? 'answer' : null
}

/**
 * A toast with a "View" action that opens the operation dialog. The dialog of
 * a background operation shows its progress; it never blocks other work.
 */
export function useWikiOperationToast(notify: Notifier = Notify.create) {
  const store = useWikiOperationsStore()
  const { t } = useI18n()
  return (
    message: string,
    id: string,
    options: Partial<QNotifyCreateOptions> = {}
  ) =>
    notify({
      message,
      color: 'info',
      position: 'top-right',
      timeout: NOTICE_TIMEOUT_MS,
      actions: [
        {
          label: t('wiki.view'),
          color: 'white',
          handler: () => {
            void store.openOperation(id)
          }
        }
      ],
      ...options
    })
}

/** Tells that an operation of this tab now runs in the background. */
export function useWikiStartNotice(notify: Notifier = Notify.create) {
  const { t } = useI18n()
  const toast = useWikiOperationToast(notify)
  return (operation: WikiOperation) => {
    const step = operation.phase === 'routing' ? 'routing' : operation.kind
    toast(t(`wiki.started.${step}`), operation.id)
  }
}

/**
 * Reacts to operation transitions from the list (SSE wiki:operation). A step
 * that waits for the user opens the dialog of an operation of this tab when
 * no dialog is open; otherwise a toast offers it. Terminal states give one
 * toast each (ADR 0154, 0157). The first list load shows nothing.
 */
export function useWikiOperationNotices(notify: Notifier = Notify.create) {
  const store = useWikiOperationsStore()
  const agent = useAgentStore()
  const { t } = useI18n()
  const toast = useWikiOperationToast(notify)
  const waitingInChat = useChatRequestToast(notify)
  const previous = new Map<string, string>()
  const shown = new Set<string>()
  let initialized = false

  function waiting(operation: WikiOperation, step: string) {
    // The open dialog of this operation already shows the step.
    if (store.dialog && store.selectedId === operation.id) return
    if (store.ownStarts.has(operation.id) && !store.dialog) {
      void store.openOperation(operation.id)
      return
    }
    toast(t(`wiki.waiting.${step}`), operation.id, { color: 'warning' })
  }

  function finished(operation: WikiOperation) {
    if (
      operation.state === 'cancelled' &&
      store.ownCancellations.has(operation.id)
    ) {
      return
    }
    const partial = operation.targets.some(
      target =>
        target.state === 'failed' || target.state === 'recovery_required'
    )
    const state =
      operation.state === 'completed' && partial ? 'partial' : operation.state
    const options: Partial<QNotifyCreateOptions> = {
      color:
        state === 'completed'
          ? 'positive'
          : state === 'failed'
            ? 'negative'
            : state === 'cancelled'
              ? 'info'
              : 'warning'
    }
    if (operation.state === 'failed' && operation.error) {
      options.caption = operation.error
    }
    // Only a completed operation has a report to view.
    if (operation.state !== 'completed') options.actions = []
    toast(
      t(`${NOTICE_GROUPS[operation.kind]}.notices.${state}`),
      operation.id,
      options
    )
  }

  return watch(
    () =>
      [
        store.loaded,
        store.operations,
        agent.chatsLoaded,
        agent.enabled
      ] as const,
    ([loaded, operations]) => {
      if (!loaded) return
      for (const operation of operations) {
        const before = previous.get(operation.id)
        const step = waitingStep(operation)
        const key = `${operation.id}:${step ?? operation.state}`
        // A chat that started the operation shows its steps and its result.
        const placement = requestPlacement(
          agent,
          operation.requesterSessionId,
          'global'
        )
        // The list of chats is not loaded: keep the change for the next run.
        if (initialized && placement === 'hold') continue
        previous.set(operation.id, key)
        if (!initialized || before === key || shown.has(key)) continue
        if (step) {
          shown.add(key)
          if (placement === 'global') {
            waiting(operation, step)
          } else if (placement === 'chat' && operation.requesterSessionId) {
            waitingInChat(operation.requesterSessionId)
          }
        } else if (
          isTerminalOperationState(operation.state) &&
          before !== undefined
        ) {
          shown.add(key)
          // The outbox puts the result into the chat (ADR 0157).
          if (placement === 'global') finished(operation)
        }
      }
      initialized = true
    },
    { immediate: true, flush: 'sync' }
  )
}
