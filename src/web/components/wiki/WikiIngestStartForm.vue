<script setup lang="ts">
import { useI18n } from 'vue-i18n'

defineProps<{ options: { label: string; value: string }[] }>()
const targets = defineModel<string[]>('targets', { required: true })
const auto = defineModel<boolean>('auto', { required: true })
const { t } = useI18n()
</script>
<template>
  <div class="text-caption">{{ t('wiki.ingest.targets') }}</div>
  <q-option-group v-model="targets" :options="options" type="checkbox" dense />
  <q-checkbox v-model="auto" :label="t('wiki.ingest.auto')" />
  <div v-if="auto" class="text-caption text-grey-6">
    {{ t('wiki.ingest.autoHint') }}
  </div>
</template>
