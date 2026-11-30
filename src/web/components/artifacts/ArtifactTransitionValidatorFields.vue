<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { AgentPresetInfo } from '@/api/types'
import AgentTemplatePicker from '@/components/agent/AgentTemplatePicker.vue'

defineProps<{
  presets: AgentPresetInfo[]
  /** The preset of the chosen template, or the one picked by hand. */
  presetId: string | null
  fromTemplate: boolean
  disable: boolean
}>()
const templateId = defineModel<string | null>('templateId', { required: true })
const emit = defineEmits<{ selectPreset: [id: string] }>()
const { t } = useI18n()
</script>

<template>
  <AgentTemplatePicker
    v-model="templateId"
    class="q-mb-md"
    :label="t('artifacts.transition.template')"
    :disable="disable"
  />
  <q-select
    :model-value="presetId"
    dense
    outlined
    emit-value
    map-options
    option-value="id"
    option-label="title"
    :disable="fromTemplate"
    :option-disable="item => !item.available"
    :options="presets"
    :label="t('artifacts.transition.validator')"
    :hint="
      fromTemplate
        ? t('artifacts.transition.validatorFromTemplate')
        : t('artifacts.transition.validatorHint')
    "
    @update:model-value="emit('selectPreset', $event)"
  />
  <div
    v-if="!presets.some(item => item.available)"
    class="text-negative q-mt-sm"
  >
    {{ t('artifacts.transition.validatorNone') }}
  </div>
</template>
