<script setup lang="ts">
import { mdiCheckAll, mdiCheckboxMultipleBlankOutline } from '@mdi/js'
import { computed } from 'vue'
import DialogHeader from '@/components/DialogHeader.vue'
import DialogButton from '@/components/buttons/DialogButton.vue'
import SubmitButton from '@/components/buttons/SubmitButton.vue'
import { useI18n } from 'vue-i18n'
import type { ExternalAssetRow } from '@/composables/notes/use-note-external-assets'
import NoteExternalAssetRow from './NoteExternalAssetRow.vue'
const props = defineProps<{
  open: boolean
  rows: ExternalAssetRow[]
  busy: boolean
  replacements: number
  canRestore: boolean
}>()
const emit = defineEmits<{
  close: []
  download: []
  restore: []
  selectAll: [value: boolean]
  inspect: [row: ExternalAssetRow]
  select: [row: ExternalAssetRow, value: boolean]
  confirm: [allow: boolean]
}>()
const { t } = useI18n()
const closeLabel = computed(() =>
  t(props.busy ? 'notes.externalAssets.stop' : 'notes.externalAssets.close')
)
const canDownload = computed(() =>
  props.rows.some(row => row.selected && row.state !== 'done')
)
</script>
<template>
  <q-dialog
    :model-value="open"
    @update:model-value="value => !value && emit('close')"
  >
    <q-card class="external-assets-dialog">
      <DialogHeader
        :title="t('notes.externalAssets.title')"
        :close-label="closeLabel"
      />
      <q-card-section class="q-py-none text-caption">{{
        t('notes.externalAssets.limits')
      }}</q-card-section>
      <q-card-section class="q-pb-none row q-gutter-x-sm">
        <q-btn
          class="app-icon-control"
          flat
          round
          dense
          :icon="mdiCheckAll"
          :disable="busy"
          :aria-label="t('notes.externalAssets.selectAll')"
          @click="emit('selectAll', true)"
        >
          <q-tooltip>{{ t('notes.externalAssets.selectAll') }}</q-tooltip>
        </q-btn>
        <q-btn
          class="app-icon-control"
          flat
          round
          dense
          :icon="mdiCheckboxMultipleBlankOutline"
          :disable="busy"
          :aria-label="t('notes.externalAssets.selectNone')"
          @click="emit('selectAll', false)"
        >
          <q-tooltip>{{ t('notes.externalAssets.selectNone') }}</q-tooltip>
        </q-btn>
      </q-card-section>
      <q-card-section class="external-assets-list scroll">
        <NoteExternalAssetRow
          v-for="row in rows"
          :key="row.url"
          :row="row"
          :busy="busy"
          @visible="emit('inspect', row)"
          @select="emit('select', row, $event)"
          @confirm="emit('confirm', $event)"
        />
      </q-card-section>
      <q-card-section v-if="replacements" class="q-py-xs" role="status">{{
        t('notes.externalAssets.result', { count: replacements })
      }}</q-card-section>
      <q-card-actions align="right">
        <DialogButton
          v-if="canRestore"
          :label="t('notes.externalAssets.restore')"
          @click="emit('restore')"
        />
        <DialogButton :label="closeLabel" @click="emit('close')" />
        <SubmitButton
          type="button"
          :loading="busy"
          :disable="!canDownload"
          :label="t('notes.externalAssets.download')"
          @click="emit('download')"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>
<style scoped>
.external-assets-dialog {
  width: 820px;
  max-width: 95vw;
  /* Fixed height: the dialog must not jump with the number of rows. */
  height: min(720px, 90vh);
  display: flex;
  flex-direction: column;
}
.external-assets-list {
  min-height: 0;
  flex: 1;
}
</style>
