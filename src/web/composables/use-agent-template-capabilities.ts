import { computed, ref, watch, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AgentTemplate } from '@/api/types'
import { useAgentStore } from '@/stores/agent-store'
import { useAgentCapabilitiesStore } from '@/stores/agent-capabilities-store'
import {
  levelOptions,
  modelOptions,
  pickLevel
} from '@/utils/agent-capability-options'

/** Owns the model catalog and dependent level choices of one open form. */
export function useAgentTemplateCapabilities(
  open: Ref<boolean>,
  template: Ref<AgentTemplate | null>,
  presetId: Ref<string | null>,
  modelId: Ref<string | null>,
  level: Ref<string | null>
) {
  const { t } = useI18n()
  const agent = useAgentStore()
  const capabilities = useAgentCapabilitiesStore()
  // Text that the user types to find a model in a long list.
  const modelFilter = ref('')

  const presetOptions = computed(() =>
    agent.presets.map(preset => ({
      value: preset.id,
      label: preset.available
        ? preset.title
        : `${preset.title} (${t('agent.unavailable')})`,
      // The agent of the edited template stays selectable, so the template can be read as saved.
      disable: !preset.available && preset.id !== template.value?.presetId
    }))
  )
  const state = computed(() =>
    presetId.value ? capabilities.entry(presetId.value) : null
  )
  const models = computed(() => state.value?.data?.models ?? [])
  const notListed = (value: string) => t('agent.templates.notListed', { value })
  // The saved model stays visible only for the agent that it was saved for.
  const savedModel = computed(() =>
    template.value?.presetId === presetId.value
      ? template.value?.modelId
      : undefined
  )
  const allModelOptions = computed(() =>
    modelOptions(models.value, savedModel.value, notListed)
  )
  const shownModelOptions = computed(() => {
    const needle = modelFilter.value.trim().toLowerCase()
    return needle === ''
      ? allModelOptions.value
      : allModelOptions.value.filter(option =>
          option.label.toLowerCase().includes(needle)
        )
  })
  const levels = computed(() =>
    levelOptions(
      models.value,
      modelId.value,
      template.value?.presetId === presetId.value
        ? template.value?.level
        : undefined,
      notListed
    )
  )
  const lastRead = computed(() => state.value?.data?.updatedAt ?? null)
  /** Picks a level that the chosen model offers, keeping the wanted one when it is listed. */
  function fitLevel(wanted: string | null) {
    level.value = pickLevel(levels.value.options, wanted ?? '') || null
  }

  // A new opening invalidates answers from an earlier form.
  let formGeneration = 0
  watch(
    open,
    isOpen => {
      if (!isOpen) return
      formGeneration += 1
      modelFilter.value = ''
      if (presetId.value) void capabilities.load(presetId.value)
    },
    { immediate: true }
  )
  function onPresetChange(value: string) {
    presetId.value = value
    // Models belong to one agent: the old choice means nothing for another.
    modelId.value = null
    level.value = null
    void capabilities.load(value)
  }
  function onModelChange(value: string | null) {
    modelId.value = value
    fitLevel(level.value)
  }
  function filterModels(value: string, update: (callback: () => void) => void) {
    update(() => {
      modelFilter.value = value
    })
  }

  async function loadModels() {
    if (!presetId.value) return
    const requested = presetId.value
    const generation = formGeneration
    const result = await capabilities.refresh(requested)
    // The user may have chosen another agent or reopened the form meanwhile.
    if (
      !result ||
      presetId.value !== requested ||
      generation !== formGeneration
    ) {
      return
    }
    // A model that the agent dropped must not stay selected silently.
    const model = result.models.find(item => item.value === modelId.value)
    if (
      modelId.value !== null &&
      !model &&
      savedModel.value !== modelId.value
    ) {
      modelId.value = null
    }
    fitLevel(level.value)
  }

  return {
    presetOptions,
    state,
    models,
    shownModelOptions,
    levels,
    lastRead,
    onPresetChange,
    onModelChange,
    filterModels,
    loadModels
  }
}
