<script setup lang="ts">
import { computed, toRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AgentConfigOption, AgentTemplate } from '@/api/types'
import { useAgentTemplateCapabilities } from '@/composables/use-agent-template-capabilities'

import AgentConfigButton from './AgentConfigButton.vue'
import AgentPresetSelect from './AgentPresetSelect.vue'

const props = defineProps<{ open: boolean; template: AgentTemplate | null }>()
const presetId = defineModel<string | null>('presetId', { required: true })
const modelId = defineModel<string | null>('modelId', { required: true })
const level = defineModel<string | null>('level', { required: true })
const emit = defineEmits<{ validityChange: [valid: boolean] }>()
const { t } = useI18n()
const {
  presetOptions,
  state,
  models,
  modelChoices,
  levels,
  launchValid,
  onPresetChange,
  onModelChange,
  loadModels
} = useAgentTemplateCapabilities(
  toRef(props, 'open'),
  toRef(props, 'template'),
  presetId,
  modelId,
  level
)
const modelOption = computed<AgentConfigOption>(() => ({
  id: 'model',
  name: t('agent.templates.model'),
  type: 'select',
  currentValue: modelId.value ?? '',
  options: modelChoices.value.map(({ value, label }) => ({
    value,
    name: label
  }))
}))
const levelOption = computed<AgentConfigOption>(() => ({
  id: 'thought_level',
  name: t('agent.templates.level'),
  type: 'select',
  currentValue: level.value ?? '',
  options: levels.value.options.map(({ value, label }) => ({
    value,
    name: label
  }))
}))
function selectPreset(value: string | null) {
  if (value !== null) onPresetChange(value)
}
function selectModel(value: string | boolean) {
  if (typeof value === 'string') onModelChange(value)
}
function selectLevel(value: string | boolean) {
  if (typeof value === 'string') level.value = value
}
watch(
  launchValid,
  valid => {
    emit('validityChange', valid)
  },
  { immediate: true }
)
</script>

<template>
  <AgentPresetSelect
    :model-value="presetId"
    :options="presetOptions"
    show-refresh
    :refreshing="state?.refreshing ?? false"
    @update:model-value="selectPreset"
    @refresh="loadModels"
  />
  <div
    v-if="state?.loading || state?.refreshing || models.length === 0"
    class="text-caption text-grey-6"
    role="status"
  >
    {{
      state?.loading || state?.refreshing
        ? t('agent.templates.loadingModels')
        : t('agent.templates.noModels')
    }}
  </div>
  <div
    v-else-if="levels.state === 'unknown' && modelId !== null"
    class="text-caption text-grey-6"
    role="status"
  >
    {{ t('agent.templates.levelUnknown') }}
  </div>
  <div v-if="state?.error" role="alert" class="text-negative text-caption">{{
    state.error
  }}</div>
  <div class="launch-options">
    <div class="column items-start">
      <div class="text-caption text-grey-6">{{
        t('agent.templates.model')
      }}</div>
      <AgentConfigButton
        class="launch-options__button"
        :option="modelOption"
        :disabled="modelChoices.length === 0"
        @select="selectModel"
      />
    </div>
    <div class="column items-start">
      <div class="text-caption text-grey-6">{{
        t('agent.templates.level')
      }}</div>
      <div v-if="levels.state === 'none'" class="text-body2">{{
        t('agent.templates.noLevel')
      }}</div>
      <AgentConfigButton
        v-else
        class="launch-options__button"
        :option="levelOption"
        :disabled="modelId === null"
        @select="selectLevel"
      />
    </div>
  </div>
  <div
    v-if="levels.state === 'none' && modelId !== null"
    role="status"
    class="text-grey-6 text-caption"
    >{{ t('agent.templates.levelNone') }}</div
  >
</template>

<style scoped>
.launch-options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.launch-options .launch-options__button {
  max-width: 100%;
}
</style>
