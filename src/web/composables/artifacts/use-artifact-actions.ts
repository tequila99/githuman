import { computed, onUnmounted, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useEventListener, useTimeout } from 'quasar'
import { useAgentStore } from '@/stores/agent-store'
import { useArtifactActionsStore } from '@/stores/artifact-actions-store'
import { useServerEvents } from '@/composables/use-server-events'
import { parseLifecycleEvent } from '@/utils/parse-lifecycle-event'
import { ARTIFACT_ACTION_EVENT_TYPES } from '@/api/types'

// Upper bound of one timer: setTimeout overflows above 2^31 ms.
const MAX_TIMER_MS = 2_147_483_647
// Lower bound of one timer: a skewed clock must not turn expiry into a request loop.
const MIN_EXPIRY_DELAY_MS = 1000

/**
 * The single owner of the pending-action queue (ADR 0116). Mount it once in
 * the layout. It reads the queue without the artifact catalog and refreshes it
 * from the existing agent stream and server events: it opens no new transport.
 */
export function useArtifactActions() {
  const store = useArtifactActionsStore()
  const agent = useAgentStore()
  const { model, loading, error } = storeToRefs(store)
  const { registerTimeout, removeTimeout } = useTimeout()

  function invalidate() {
    void model.value?.invalidate()
  }
  function scheduleExpiry() {
    removeTimeout()
    const value = model.value
    const at = value?.nextExpiry()
    if (!value || at === null || at === undefined) return
    registerTimeout(
      () => {
        // Drop confirmation first, then ask the server what is left.
        value.expire()
        invalidate()
      },
      Math.min(Math.max(at - Date.now(), MIN_EXPIRY_DELAY_MS), MAX_TIMER_MS)
    )
  }

  void store.bootstrap()
  watch(
    () => agent.artifactActionsVersion,
    () => invalidate()
  )
  // A closed chat removes its requests without an artifact-actions event.
  watch(
    () => Object.keys(agent.chats).join(),
    () => invalidate()
  )
  watch(
    () => [
      model.value,
      model.value?.state.items,
      model.value?.state.inspection
    ],
    scheduleExpiry,
    { immediate: true }
  )
  useEventListener(document, 'visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    if (!model.value) void store.bootstrap()
    model.value?.expire()
    invalidate()
  })
  const events = useServerEvents(['artifacts:changed'], invalidate)
  // A state event changes the queue at once; a missing payload means a catch-up.
  const lifecycle = useServerEvents(ARTIFACT_ACTION_EVENT_TYPES, data => {
    const event = parseLifecycleEvent(data)
    const value = model.value
    if (!event) {
      invalidate()
    } else if (event.storeId === value?.storeId) {
      value.applyLifecycle(event.id, event.state)
    }
  })
  onUnmounted(() => {
    events.close()
    lifecycle.close()
    store.dispose()
  })

  const count = computed(() => model.value?.state.items.length ?? 0)
  return {
    model,
    count,
    loading,
    error,
    retry: () => (model.value ? model.value.invalidate() : store.bootstrap())
  }
}
