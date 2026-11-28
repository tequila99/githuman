import { shallowReactive } from 'vue'
import { defineStore } from 'pinia'
import { agentCapabilitiesApi as api } from '@/api/agent-capabilities'
import type { AgentCapabilities } from '@/api/types'
import { errorMessage } from '@/utils/error-message'

export interface AgentCapabilitiesEntry {
  data: AgentCapabilities | null
  /** True while the cached lists are read. */
  loading: boolean
  /** True while the server runs a probe session; it can take a minute. */
  refreshing: boolean
  error: string | null
}

// Shared read-only value for agents that were not asked yet.
const EMPTY_ENTRY: AgentCapabilitiesEntry = Object.freeze({
  data: null,
  loading: false,
  refreshing: false,
  error: null
})

/**
 * The models and levels that each agent listed (ADR 0136). `load` reads what
 * earlier sessions showed; `refresh` makes the server start the agent to read
 * the lists again.
 */
export const useAgentCapabilitiesStore = defineStore(
  'agent-capabilities',
  () => {
    const entries = shallowReactive(new Map<string, AgentCapabilitiesEntry>())

    function entry(presetId: string): AgentCapabilitiesEntry {
      return entries.get(presetId) ?? EMPTY_ENTRY
    }
    function patch(presetId: string, next: Partial<AgentCapabilitiesEntry>) {
      entries.set(presetId, { ...entry(presetId), ...next })
    }

    /** Reads the cached lists. A probe that is running keeps its own result. */
    async function load(presetId: string): Promise<void> {
      if (entry(presetId).loading || entry(presetId).refreshing) return
      patch(presetId, { loading: true, error: null })
      try {
        const data = await api.get(presetId)
        // A refresh that began meanwhile has the newer data.
        if (!entry(presetId).refreshing) patch(presetId, { data })
      } catch (cause) {
        patch(presetId, { error: errorMessage(cause) })
      } finally {
        patch(presetId, { loading: false })
      }
    }

    /** Resolves to the new lists, or null when the agent could not be read. */
    async function refresh(
      presetId: string
    ): Promise<AgentCapabilities | null> {
      if (entry(presetId).refreshing) return null
      patch(presetId, { refreshing: true, error: null })
      try {
        const data = await api.refresh(presetId)
        patch(presetId, { data })
        return data
      } catch (cause) {
        // The old lists stay: they are still the best that is known.
        patch(presetId, { error: errorMessage(cause) })
        return null
      } finally {
        patch(presetId, { refreshing: false })
      }
    }

    return { entries, entry, load, refresh }
  }
)
