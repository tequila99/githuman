import { computed, ref } from 'vue'
import { defineStore, acceptHMRUpdate } from 'pinia'
import { apiGet } from '@/api/client'
import type { AgentLimits } from '@/api/types'
import { useServerEvents } from '@/composables/use-server-events'
import { errorMessage } from '@/utils/error-message'
import { singleFlight } from '@/utils/single-flight'

/** Subscription limits of the agents with open sessions (ADR 0123). */
export const useAgentLimitsStore = defineStore('agent-limits', () => {
  const agents = ref<AgentLimits[]>([])
  const error = ref<string | null>(null)
  const dialogOpen = ref(false)
  let events: { close: () => void } | null = null

  const reachedCount = computed(
    () => agents.value.filter(agent => agent.reached).length
  )

  const refresh = singleFlight(async () => {
    try {
      agents.value = await apiGet<AgentLimits[]>('/api/agent/limits')
      error.value = null
    } catch (err) {
      // Old numbers must not look current.
      agents.value = []
      error.value = errorMessage(err)
    }
  })

  /** Loads the limits and follows their changes. A second call does nothing. */
  function start(): void {
    if (events) return
    events = useServerEvents(['agent-limits:changed'], () => void refresh())
    void refresh()
  }

  function show(): void {
    dialogOpen.value = true
  }

  return { agents, error, dialogOpen, reachedCount, refresh, start, show }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useAgentLimitsStore, import.meta.hot))
}
