import { apiGet, apiPost } from '@/api/client'
import type { AgentCapabilities } from '@/api/types'

const base = (presetId: string) =>
  `/api/agent/presets/${encodeURIComponent(presetId)}/capabilities`

export const agentCapabilitiesApi = {
  /** What earlier sessions showed. It starts no agent. */
  get: (presetId: string, signal?: AbortSignal) =>
    apiGet<AgentCapabilities>(base(presetId), signal),
  /** Starts a short-lived agent session; it can take a minute. */
  refresh: (presetId: string) =>
    apiPost<AgentCapabilities>(`${base(presetId)}/refresh`)
}
