<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import DialogHeader from '@/components/DialogHeader.vue'
import DialogButton from '@/components/buttons/DialogButton.vue'
import SubmitButton from '@/components/buttons/SubmitButton.vue'
import WikiIngestLibrarianChoice from './WikiIngestLibrarianChoice.vue'
import WikiIngestProgress from './WikiIngestProgress.vue'
import WikiTranscript from './WikiTranscript.vue'
import { useWikiStore } from '@/stores/wiki-store'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { useWikiQuery } from '@/composables/wiki/use-wiki-query'
import { useWikiTargetOptions } from '@/composables/wiki/use-wiki-target-options'

const { t } = useI18n()
const wikis = useWikiStore()
const store = useWikiOperationsStore()
const {
  open,
  operation,
  answer,
  expired,
  active,
  busy,
  question,
  selected,
  saveTargets,
  templateId,
  presetId,
  template,
  shownPresetId,
  presetOptions,
  choice,
  canAsk,
  title,
  ask,
  choose,
  cancel,
  save,
  close
} = useWikiQuery()
const wikiOptions = useWikiTargetOptions(() => wikis.wikis)
</script>

<template>
  <q-dialog :model-value="open" @update:model-value="close">
    <q-card class="wiki-query">
      <DialogHeader :title="title" :close-label="t('wiki.query.close')" />
      <q-card-section class="column q-gutter-y-md q-pt-none">
        <template v-if="!operation">
          <q-input
            v-model="question"
            type="textarea"
            autogrow
            dense
            outlined
            :label="t('wiki.query.question')"
            :hint="t('wiki.query.questionHint')"
            maxlength="16000"
          />
          <q-select
            v-model="selected"
            multiple
            use-chips
            emit-value
            map-options
            dense
            outlined
            :options="wikiOptions"
            :label="t('wiki.query.scope')"
            :hint="t('wiki.query.scopeHint')"
          />
        </template>
        <WikiIngestLibrarianChoice
          v-else-if="operation.state === 'awaiting_choice'"
          v-model:template-id="templateId"
          v-model:preset-id="presetId"
          :preset-options="presetOptions"
          :shown-preset-id="shownPresetId"
          :from-template="template !== null"
          :busy="busy"
          :can-choose="choice !== null"
          @choose="choose"
        />
        <template v-else-if="answer">
          <div class="text-caption text-grey">
            {{
              expired
                ? t('wiki.query.expired')
                : t('wiki.query.expires', { at: answer.expiresAt })
            }}
          </div>
          <div>{{ t('wiki.query.inPreview') }}</div>
          <q-select
            v-model="saveTargets"
            multiple
            use-chips
            emit-value
            map-options
            dense
            outlined
            :options="wikiOptions"
            :label="t('wiki.query.saveTargets')"
          />
        </template>
        <WikiIngestProgress
          v-else-if="operation.kind === 'save_answer'"
          :operation="operation"
          :transcript="store.transcript"
        />
        <template v-else>
          <div v-if="active" class="row items-center q-gutter-sm">
            <q-spinner-dots color="primary" />
            <span>{{ t('wiki.query.working') }}</span>
          </div>
          <div class="text-caption ellipsis-3-lines">
            {{ operation.question }}
          </div>
          <WikiTranscript :entries="store.transcript" />
          <div v-if="operation.error" class="text-negative">
            {{ operation.error }}
          </div>
        </template>
        <div v-if="store.error" class="text-negative">{{ store.error }}</div>
      </q-card-section>
      <q-card-actions align="right">
        <DialogButton
          v-if="active"
          color="warning"
          :label="t('wiki.query.cancel')"
          :disable="busy"
          @click="cancel"
        />
        <SubmitButton
          v-if="!operation"
          type="button"
          unelevated
          :loading="busy"
          :disable="!canAsk"
          :label="t('wiki.query.ask')"
          @click="ask"
        />
        <SubmitButton
          v-if="answer"
          type="button"
          unelevated
          :loading="busy"
          :disable="expired || !saveTargets.length || busy"
          :label="t('wiki.query.save')"
          @click="save"
        />
        <DialogButton :label="t('wiki.query.close')" @click="close" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.wiki-query {
  width: 720px;
  max-width: 94vw;
}
</style>
