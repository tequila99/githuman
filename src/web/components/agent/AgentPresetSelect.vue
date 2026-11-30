<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import RefreshButton from '@/components/buttons/RefreshButton.vue'

defineProps<{
  options: { value: string; label: string; disable: boolean }[]
  disable?: boolean
  hint?: string | undefined
  showRefresh?: boolean
  refreshing?: boolean
}>()
const presetId = defineModel<string | null>({ required: true })
const emit = defineEmits<{ refresh: [] }>()
const { t } = useI18n()
</script>

<template>
  <q-select
    v-model="presetId"
    dense
    outlined
    emit-value
    map-options
    :disable="disable"
    :label="t('agent.newChat.agent')"
    :hint="hint"
    :options="options"
  >
    <template v-if="showRefresh" #append>
      <RefreshButton
        type="button"
        :tooltip="t('agent.templates.loadModelsHint')"
        :aria-label="t('agent.templates.loadModels')"
        :loading="refreshing"
        :disable="!presetId || refreshing || disable"
        @click.stop="emit('refresh')"
      />
    </template>
  </q-select>
</template>
