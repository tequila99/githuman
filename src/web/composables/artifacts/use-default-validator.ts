import { computed, ref, watch, type Ref } from 'vue'
import { useAgentTemplateStore } from '@/stores/agent-template-store'

/** A default is only an initial choice; a late read must not replace user input. */
export function useDefaultValidator(open: Ref<boolean>) {
  const store = useAgentTemplateStore()
  const selected = ref<string | null>(null)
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
      if (!isOpen) {
        loading.value = false
        return
      }
      edited = false
      selected.value = null
      loading.value = true
      try {
        await store.load()
        if (current === generation && !edited) {
          selected.value =
            store.templates.find(item => item.isDefaultValidator)?.id ?? null
        }
      } finally {
        if (current === generation) loading.value = false
      }
    },
    { immediate: true }
  )
  return { templateId, loading }
}
