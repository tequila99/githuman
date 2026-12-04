import { computed, ref, watch, type Ref } from 'vue'
import type { AgentTemplateRole } from '@/api/types'
import { useAgentTemplateStore } from '@/stores/agent-template-store'

/**
 * Selects the template that owns a service role as the initial choice.
 * A late read never replaces a value that the user already edited.
 */
export function useDefaultRoleTemplate(
  open: Ref<boolean>,
  role: AgentTemplateRole
) {
  const store = useAgentTemplateStore()
  const selected = ref<string | null>(null)
  const defaultId = ref<string | null>(null)
  const loading = ref(false)
  let generation = 0
  let edited = false
  const templateId = computed({
    get: () => selected.value,
    set: (value: string | null) => {
      edited = true
      selected.value = value
    }
  })
  watch(
    open,
    async isOpen => {
      const current = ++generation
      defaultId.value = null
      if (!isOpen) {
        loading.value = false
        return
      }
      edited = false
      selected.value = null
      loading.value = true
      try {
        await store.load()
        if (current === generation && !edited && !store.error) {
          defaultId.value =
            store.templates.find(item => item.roles.includes(role))?.id ?? null
          selected.value = defaultId.value
        }
      } finally {
        if (current === generation) loading.value = false
      }
    },
    { immediate: true }
  )
  return { templateId, defaultId, loading }
}
