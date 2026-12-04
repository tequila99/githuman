<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { mdiCogOutline, mdiHelpCircleOutline, mdiStethoscope } from '@mdi/js'
import AddButton from '@/components/buttons/AddButton.vue'

defineProps<{
  options: { value: string; label: string }[]
  wikiId: string | null
  hasCurrent: boolean
  checking: boolean
}>()
const emit = defineEmits<{
  wiki: [id: string]
  create: []
  settings: []
  check: []
  query: []
}>()
const { t } = useI18n()
</script>
<template>
  <div class="row no-wrap items-center q-pa-sm q-gutter-xs">
    <q-select
      class="col"
      dense
      outlined
      emit-value
      map-options
      :model-value="wikiId"
      :options="options"
      :label="t('wiki.select')"
      @update:model-value="(id: string) => emit('wiki', id)"
    />
    <AddButton :tooltip="t('wiki.new')" @click="emit('create')" />
    <q-btn
      flat
      dense
      round
      class="app-icon-control"
      :icon="mdiHelpCircleOutline"
      :disable="!hasCurrent"
      :aria-label="t('wiki.query.title')"
      @click="emit('query')"
    >
      <q-tooltip>{{ t('wiki.query.title') }}</q-tooltip>
    </q-btn>
    <q-btn
      flat
      dense
      round
      class="app-icon-control"
      :icon="mdiCogOutline"
      :disable="!hasCurrent"
      :aria-label="t('wiki.settings')"
      @click="emit('settings')"
    >
      <q-tooltip>{{ t('wiki.settings') }}</q-tooltip>
    </q-btn>
    <q-btn
      flat
      dense
      round
      class="app-icon-control"
      :icon="mdiStethoscope"
      :loading="checking"
      :disable="!hasCurrent"
      :aria-label="t('wiki.check')"
      @click="emit('check')"
    >
      <q-tooltip>{{ t('wiki.check') }}</q-tooltip>
    </q-btn>
  </div>
</template>
