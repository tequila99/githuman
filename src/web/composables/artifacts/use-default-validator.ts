import { computed, ref, watch, type Ref } from 'vue'
import { DEFAULT_VALIDATOR_ROLE } from '@/api/types'
import { useAgentTemplateStore } from '@/stores/agent-template-store'

/** A default is only an initial choice; a late read must not replace user input. */
export function useDefaultValidator(open: Ref<boolean>) {
  const store = useAgentTemplateStore()
  const selected = ref<string | null>(null)
  const loading = ref(false)
  const defaultId = ref<string | null>(null)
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
            store.templates.find(item =>
              item.roles.includes(DEFAULT_VALIDATOR_ROLE)
            )?.id ?? null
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
