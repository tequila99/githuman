<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import WikiTargetPicker from './WikiTargetPicker.vue'

defineProps<{ options: { label: string; value: string }[] }>()
const targets = defineModel<string[]>('targets', { required: true })
const auto = defineModel<boolean>('auto', { required: true })
const { t } = useI18n()
</script>
<template>
  <WikiTargetPicker v-model="targets" :options="options" :disable="auto" />
  <div v-if="!auto && !targets.length" class="text-caption text-grey-6">
    {{ t('wiki.ingest.noTargets') }}
  </div>
  <q-checkbox v-model="auto" :label="t('wiki.ingest.auto')" />
  <div v-if="auto" class="text-caption text-grey-6">
    {{ t('wiki.ingest.autoHint') }}
  </div>
</template>
