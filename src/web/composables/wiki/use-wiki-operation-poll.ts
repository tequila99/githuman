import { watch } from 'vue'
import { useInterval } from 'quasar'
import { isTerminalOperationState } from '../../../shared/wiki/operation-state'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'

// Poll interval of the progress of an open active operation.
const POLL_INTERVAL_MS = 1500

/**
 * Refreshes the operation and transcript that the open dialog shows. SSE gives
 * state changes only; the librarian transcript has no event.
 */
export function useWikiOperationPoll() {
  const store = useWikiOperationsStore()
  const { registerInterval, removeInterval } = useInterval()
  watch(
    () => [store.dialog, store.selectedId] as const,
    ([open, id]) => {
      removeInterval()
      if (!open || !id) return
      registerInterval(() => {
        const current = store.operation
        if (current && !isTerminalOperationState(current.state)) {
          void store.loadOperation(id)
        }
      }, POLL_INTERVAL_MS)
    },
    { immediate: true }
  )
}
