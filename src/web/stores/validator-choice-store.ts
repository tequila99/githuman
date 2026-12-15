import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { apiGet, apiPost } from '@/api/client'
import { useAgentStore } from '@/stores/agent-store'
import { errorMessage } from '@/utils/error-message'
import { singleFlight } from '@/utils/single-flight'
import type { AgentStartChoice, PendingValidatorChoice } from '@/api/types'

/**
 * Open requests to choose a validator (ADR 0169). The server owns the list: it
 * keeps a request in memory only while its chat lives. The dialog and the chat
 * both read this one list.
 */
export const useValidatorChoiceStore = defineStore('validator-choices', () => {
  const agent = useAgentStore()
  const requests = shallowRef<PendingValidatorChoice[]>([])
  const error = ref('')

  const load = singleFlight(async () => {
    try {
      requests.value = await apiGet<PendingValidatorChoice[]>(
        '/api/artifact-validator-choices'
      )
      error.value = ''
    } catch (cause) {
      error.value = errorMessage(cause)
    }
  })

  /** Sends the decision and reads the list again; a refusal is thrown. */
  async function decide(id: string, choice: AgentStartChoice | null) {
    try {
      await apiPost(`/api/artifact-validator-choices/${id}`, { choice })
    } finally {
      await load()
    }
  }

  // The footer and the tabs create this store also when the server offers no agents.
  watch(
    () => (agent.enabled ? agent.artifactActionsVersion : null),
    version => {
      if (version === null) {
        requests.value = []
      } else {
        void load()
      }
    },
    { immediate: true }
  )
  // The store has no component, so the Quasar composable has no scope to clean up.
  if (typeof document !== 'undefined') {
    const onVisible = () => {
      if (agent.enabled && document.visibilityState === 'visible') void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    onScopeDispose(() =>
      document.removeEventListener('visibilitychange', onVisible)
    )
  }

  return { requests, error, load, decide }
})
