import { computed, shallowRef, watch, type Ref } from 'vue'
import { DEFAULT_VALIDATOR_ROLE } from '@/api/types'
import { useAgentStore } from '@/stores/agent-store'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { useArtifactTransitionStore } from '@/stores/artifact-transition-store'
import { useDefaultValidator } from './use-default-validator'

/** Holds the validator choice of a transition: a template or a preset picked by hand. */
export function useTransitionValidator(
  open: Ref<boolean>,
  submitError: Ref<string | null>
) {
  const agent = useAgentStore()
  const store = useArtifactTransitionStore()
  const templateStore = useAgentTemplateStore()
  // The validator that the user picked by hand. A chosen template does not change it.
  const presetId = shallowRef<string | null>(null)
  const { templateId, defaultId, loading } = useDefaultValidator(open)

  const presets = computed(() => agent.presets)
  const template = computed(() => templateStore.byId(templateId.value))
  const shownPresetId = computed(
    () => template.value?.presetId ?? presetId.value
  )
  const isAvailable = (id: string | null | undefined) =>
    presets.value.some(item => item.id === id && item.available)
  const presetAvailable = computed(() => isAvailable(shownPresetId.value))
  /** True when the default validator is chosen and usable, so the picker can stay hidden. */
  const defaultSelected = computed(
    () =>
      !submitError.value &&
      template.value !== null &&
      template.value.id === defaultId.value &&
      template.value.roles.includes(DEFAULT_VALIDATOR_ROLE) &&
      isAvailable(template.value.presetId)
  )

  watch(
    open,
    value => {
      if (value) presetId.value = store.lastPreset()
    },
    { immediate: true }
  )

  function selectPreset(value: string) {
    presetId.value = value
    templateId.value = null
  }
  /** The start request body: a template with its revision, or the preset. */
  function choice() {
    if (template.value) {
      return {
        templateId: template.value.id,
        templateRevision: template.value.revision
      }
    }
    return shownPresetId.value ? { presetId: shownPresetId.value } : null
  }
  /** The template may be changed or deleted: read the list again so the user can fix it. */
  async function recover(failedId: string) {
    defaultId.value = null
    await templateStore.load()
    if (!templateStore.byId(failedId)) templateId.value = null
  }

  return {
    templateId,
    template,
    presets,
    shownPresetId,
    presetAvailable,
    defaultSelected,
    loading,
    selectPreset,
    choice,
    recover
  }
}
