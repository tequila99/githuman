<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import DialogHeader from '@/components/DialogHeader.vue'
import DialogButton from '@/components/buttons/DialogButton.vue'
import SubmitButton from '@/components/buttons/SubmitButton.vue'
import WikiIngestStartForm from './WikiIngestStartForm.vue'
import WikiIngestLibrarianChoice from './WikiIngestLibrarianChoice.vue'
import WikiIngestTargetsConfirm from './WikiIngestTargetsConfirm.vue'
import WikiIngestProgress from './WikiIngestProgress.vue'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { useWikiIngest } from '@/composables/wiki/use-wiki-ingest'

const { t } = useI18n()
const store = useWikiOperationsStore()
const {
  open,
  operation,
  active,
  busy,
  targets,
  auto,
  newWiki,
  newWikiName,
  templateId,
  presetId,
  template,
  shownPresetId,
  presetOptions,
  wikiOptions,
  choice,
  canStart,
  title,
  start,
  decideLibrarian,
  confirmTargets,
  cancel,
  close
} = useWikiIngest()
</script>

<template>
  <q-dialog :model-value="open" @update:model-value="close">
    <q-card class="wiki-ingest">
      <DialogHeader :title="title" :close-label="t('wiki.ingest.close')" />
      <q-card-section class="column no-wrap q-gutter-y-md q-pt-none">
        <div v-if="operation?.note || store.note" class="text-caption ellipsis">
          {{ operation?.note?.path ?? store.note?.path }}
        </div>
        <WikiIngestStartForm
          v-if="!operation"
          v-model:targets="targets"
          v-model:auto="auto"
          :options="wikiOptions"
        />
        <WikiIngestLibrarianChoice
          v-else-if="operation.state === 'awaiting_choice'"
          v-model:template-id="templateId"
          v-model:preset-id="presetId"
          :preset-options="presetOptions"
          :shown-preset-id="shownPresetId"
          :from-template="template !== null"
          :busy="busy"
          :can-choose="choice !== null"
          @choose="decideLibrarian"
        />
        <WikiIngestTargetsConfirm
          v-else-if="operation.state === 'awaiting_targets'"
          v-model:targets="targets"
          v-model:new-wiki="newWiki"
          v-model:new-wiki-name="newWikiName"
          :options="wikiOptions"
          :reason="operation.routeProposal?.reason ?? null"
          :busy="busy"
          :can-confirm="targets.length > 0"
          @confirm="confirmTargets"
        />
        <WikiIngestProgress
          v-else-if="operation"
          :operation="operation"
          :transcript="store.transcript"
        />
        <div v-if="store.error" class="text-negative">{{ store.error }}</div>
      </q-card-section>
      <q-card-actions align="right">
        <DialogButton
          v-if="active"
          color="warning"
          :label="t('wiki.ingest.cancel')"
          :disable="busy"
          @click="cancel"
        />
        <SubmitButton
          v-if="!operation"
          type="button"
          unelevated
          :loading="busy"
          :disable="!canStart"
          :label="t('wiki.ingest.start')"
          @click="start"
        />
        <DialogButton :label="t('wiki.ingest.close')" @click="close" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.wiki-ingest {
  width: 560px;
  max-width: 94vw;
}
</style>
