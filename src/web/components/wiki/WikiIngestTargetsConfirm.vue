<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import SubmitButton from '@/components/buttons/SubmitButton.vue'

defineProps<{
  options: { label: string; value: string }[]
  reason: string | null
  busy: boolean
  canConfirm: boolean
}>()
const targets = defineModel<string[]>('targets', { required: true })
const newWiki = defineModel<boolean>('newWiki', { required: true })
const newWikiName = defineModel<string>('newWikiName', { required: true })
const emit = defineEmits<{ confirm: [] }>()
const { t } = useI18n()
</script>
<template>
  <div class="text-caption">{{ t('wiki.ingest.proposed') }}</div>
  <div v-if="reason" class="text-body2">{{ reason }}</div>
  <q-option-group v-model="targets" :options="options" type="checkbox" dense />
  <q-checkbox v-model="newWiki" :label="t('wiki.ingest.newWiki')" />
  <q-input
    v-if="newWiki"
    v-model="newWikiName"
    dense
    outlined
    :label="t('wiki.name')"
  />
  <SubmitButton
    type="button"
    unelevated
    :loading="busy"
    :disable="!canConfirm"
    :label="t('wiki.ingest.confirmTargets')"
    @click="emit('confirm')"
  />
</template>
