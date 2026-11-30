import { apiDelete, apiGet, apiPost, apiPut } from '@/api/client'
import type {
  AgentTemplate,
  CreateAgentTemplateRequest,
  UpdateAgentTemplateRequest
} from '@/api/types'

const BASE = '/api/agent/templates'

export const agentTemplatesApi = {
  list: (signal?: AbortSignal) => apiGet<AgentTemplate[]>(BASE, signal),
  create: (body: CreateAgentTemplateRequest) =>
    apiPost<AgentTemplate>(BASE, body),
  update: (id: string, body: UpdateAgentTemplateRequest) =>
    apiPut<AgentTemplate>(`${BASE}/${encodeURIComponent(id)}`, body),
  remove: (
    id: string,
    expectedRevision: number,
    replacement?: Pick<AgentTemplate, 'id' | 'revision'>
  ) => {
    const query = new URLSearchParams({
      expectedRevision: String(expectedRevision)
    })
    if (replacement) {
      query.set('replacementId', replacement.id)
      query.set('replacementRevision', String(replacement.revision))
    }
    return apiDelete<undefined>(`${BASE}/${encodeURIComponent(id)}?${query}`)
  }
}
