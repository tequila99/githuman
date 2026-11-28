<script setup lang="ts">
import { toRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AgentTemplate } from '@/api/types'
import { useAgentTemplateCapabilities } from '@/composables/use-agent-template-capabilities'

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
  shownModelOptions,
  levels,
  lastRead,
  onPresetChange,
  onModelChange,
  filterModels,
  loadModels
} = useAgentTemplateCapabilities(
  toRef(props, 'open'),
  toRef(props, 'template'),
  presetId,
  modelId,
  level
)
watch(
  () => levels.value.state,
  levelState => {
    emit('validityChange', levelState !== 'none')
  },
  { immediate: true }
)
</script>

<template>
  <q-select
    :model-value="presetId"
    dense
    outlined
    emit-value
    map-options
    :label="t('agent.newChat.agent')"
    :options="presetOptions"
    @update:model-value="onPresetChange"
  />
  <div class="row no-wrap items-start q-gutter-x-sm">
    <q-select
      class="col"
      :model-value="modelId"
      dense
      outlined
      use-input
      hide-selected
      fill-input
      input-debounce="0"
      emit-value
      map-options
      option-value="value"
      option-label="label"
      :label="t('agent.templates.model')"
      :options="shownModelOptions"
      :loading="state?.loading || state?.refreshing"
      :hint="
        models.length === 0
          ? t('agent.templates.noModels')
          : lastRead
            ? t('agent.templates.modelsRead', {
                time: new Date(lastRead).toLocaleString()
              })
            : undefined
      "
      @filter="filterModels"
      @update:model-value="onModelChange"
    />
    <q-btn
      no-caps
      outline
      dense
      padding="6px 12px"
      :loading="state?.refreshing"
      :disable="!presetId || state?.refreshing"
      :label="t('agent.templates.loadModels')"
      @click="loadModels"
    >
      <q-tooltip>{{ t('agent.templates.loadModelsHint') }}</q-tooltip>
    </q-btn>
  </div>
  <div v-if="state?.error" role="alert" class="text-negative text-caption">{{
    state.error
  }}</div>
  <q-select
    v-model="level"
    dense
    outlined
    emit-value
    map-options
    option-value="value"
    option-label="label"
    :disable="levels.state === 'none'"
    :label="t('agent.templates.level')"
    :options="levels.options"
    :hint="
      levels.state === 'unknown' && modelId !== null
        ? t('agent.templates.levelUnknown')
        : undefined
    "
  />
  <div
    v-if="levels.state === 'none' && modelId !== null"
    role="alert"
    class="text-negative text-caption"
    >{{ t('agent.templates.levelNone') }}</div
  >
  <div class="text-caption text-grey-6">{{
    t('agent.templates.checkedAtLaunch')
  }}</div>
</template>
