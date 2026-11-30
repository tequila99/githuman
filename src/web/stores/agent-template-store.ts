import { ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { agentTemplatesApi as api } from '@/api/agent-templates'
import {
  DEFAULT_VALIDATOR_ROLE,
  type AgentTemplate,
  type CreateAgentTemplateRequest
} from '@/api/types'
import { errorMessage } from '@/utils/error-message'
import { singleFlight } from '@/utils/single-flight'

// Reads that a change outdated are repeated at most this many times.
const MAX_LOAD_ATTEMPTS = 3

/**
 * Launch templates of this repository (ADR 0136). The server owns the list;
 * the store keeps the last read and replaces it after every change.
 */
export const useAgentTemplateStore = defineStore('agent-templates', () => {
  const templates = shallowRef<AgentTemplate[]>([])
  const loaded = ref(false)
  const error = ref<string | null>(null)

  // Grows with each change. A read that began before a change is older than it.
  let version = 0

  const load = singleFlight(async () => {
    try {
      for (let attempt = 0; attempt < MAX_LOAD_ATTEMPTS; attempt += 1) {
        const seen = version
        const list = await api.list()
        // An older snapshot must not erase a template that a change added meanwhile.
        if (seen === version) {
          templates.value = list
          break
        }
      }
      error.value = null
    } catch (cause) {
      error.value = errorMessage(cause)
    } finally {
      loaded.value = true
    }
  })

  function byId(id: string | null): AgentTemplate | null {
    return templates.value.find(item => item.id === id) ?? null
  }

  // Keep the successful choice even if the following list refresh fails.
  function reconcileRoles(selected: AgentTemplate) {
    if (!selected.roles.length) return
    templates.value = templates.value.map(item => {
      if (item.id === selected.id) return item
      const roles = item.roles.filter(role => !selected.roles.includes(role))
      return roles.length === item.roles.length
        ? item
        : {
            ...item,
            roles,
            revision: item.revision + 1,
            isDefaultValidator: roles.includes(DEFAULT_VALIDATOR_ROLE)
          }
    })
  }

  /** Rejects with the server message; a name conflict has code GHT_AGENT_TEMPLATE_NAME_TAKEN. */
  async function create(input: CreateAgentTemplateRequest) {
    const created = await api.create(input)
    version += 1
    reconcileRoles(created)
    templates.value = [...templates.value, created]
    if (created.roles.length) await load()
    return created
  }

  async function update(
    id: string,
    expectedRevision: number,
    input: CreateAgentTemplateRequest
  ) {
    const updated = await api.update(id, { ...input, expectedRevision })
    version += 1
    reconcileRoles(updated)
    templates.value = templates.value.map(item =>
      item.id === id ? updated : item
    )
    if (updated.roles.length) await load()
    return updated
  }

  async function remove(
    id: string,
    expectedRevision: number,
    replacement?: AgentTemplate
  ) {
    if (replacement) {
      await api.remove(id, expectedRevision, replacement)
    } else {
      await api.remove(id, expectedRevision)
    }
    version += 1
    templates.value = templates.value.filter(item => item.id !== id)
    if (replacement) {
      // Local fallback: load() below replaces it with the server revision.
      templates.value = templates.value.map(item =>
        item.id === replacement.id
          ? {
              ...item,
              revision: replacement.revision + 1,
              roles: [...new Set([...item.roles, DEFAULT_VALIDATOR_ROLE])],
              isDefaultValidator: true
            }
          : item
      )
      await load()
    }
  }

  return { templates, loaded, error, load, byId, create, update, remove }
})
