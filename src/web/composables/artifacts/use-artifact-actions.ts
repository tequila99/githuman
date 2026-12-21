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
    // One timer serves the nearest request expiry and the nearest end of a shown decision.
    const expiry = value?.nextExpiry() ?? null
    const times = [expiry, value?.nextDecisionEnd()].filter(
      (item): item is number => typeof item === 'number'
    )
    const at = times.length ? Math.min(...times) : null
    if (!value || at === null) return
    registerTimeout(
      () => {
        value.pruneDecisions()
        // The end of a shown decision expires nothing: keep the open dialog as it is.
        if (expiry !== null && expiry <= Date.now()) {
          // Drop confirmation first, then ask the server what is left.
          value.expire()
          invalidate()
        } else {
          scheduleExpiry()
        }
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
      model.value?.state.inspection,
      Object.keys(model.value?.decisions ?? {}).join()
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
