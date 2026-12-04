import { useI18n } from 'vue-i18n'
import { computed, onMounted, type Ref } from 'vue'
import { DEFAULT_LIBRARIAN_ROLE } from '@/api/types'
import { useAgentStore } from '@/stores/agent-store'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { templateCaption } from '@/utils/agent-preset-options'

/** Coordinates template selection and the template list. */
export function useAgentTemplatePicker(selected: Ref<string | null>) {
  const { t } = useI18n()
  const agent = useAgentStore()
  const store = useAgentTemplateStore()

  const options = computed(() =>
    store.templates.map(template => {
      const preset = agent.presets.find(item => item.id === template.presetId)
      return {
        value: template.id,
        isDefaultValidator: template.isDefaultValidator,
        isDefaultLibrarian: template.roles.includes(DEFAULT_LIBRARIAN_ROLE),
        label: template.name,
        caption: templateCaption(
          preset?.title,
          template,
          t('agent.templates.noLevel')
        )
      }
    })
  )
  onMounted(() => {
    void store.load()
  })

  /** A new template is chosen at once, so the user does not pick it again. */
  function onSaved(template: { id: string }) {
    selected.value = template.id
  }
  async function refresh(keepMissing = false) {
    await store.load()
    // A template that disappeared cannot stay chosen.
    if (
      !keepMissing &&
      selected.value !== null &&
      !store.byId(selected.value)
    ) {
      selected.value = null
    }
  }
  return {
    options,
    error: computed(() => store.error),
    onSaved,
    refresh
  }
}
