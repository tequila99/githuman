<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import AgentTemplatePicker from '@/components/agent/AgentTemplatePicker.vue'
import AgentPresetSelect from '@/components/agent/AgentPresetSelect.vue'
import SubmitButton from '@/components/buttons/SubmitButton.vue'
import type { PresetOption } from '@/utils/agent-preset-options'

defineProps<{
  presetOptions: PresetOption[]
  shownPresetId: string | null
  fromTemplate: boolean
  busy: boolean
  canChoose: boolean
}>()
const templateId = defineModel<string | null>('templateId', { required: true })
const presetId = defineModel<string | null>('presetId', { required: true })
const emit = defineEmits<{ choose: [] }>()
const { t } = useI18n()
</script>
<template>
  <div class="text-caption">{{ t('wiki.ingest.chooseLibrarian') }}</div>
  <AgentTemplatePicker
    v-model="templateId"
    :label="t('agent.newChat.template')"
    :disable="busy"
  />
  <AgentPresetSelect
    :model-value="shownPresetId"
    :options="presetOptions"
    :disable="busy || fromTemplate"
    @update:model-value="presetId = $event"
  />
  <SubmitButton
    type="button"
    unelevated
    :loading="busy"
    :disable="!canChoose"
    :label="t('wiki.ingest.librarian')"
    @click="emit('choose')"
  />
</template>
