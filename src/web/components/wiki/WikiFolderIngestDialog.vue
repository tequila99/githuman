<script setup lang="ts">
import { ref } from 'vue'
import { useDialogPluginComponent, useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import FormDialogCard from '@/components/FormDialogCard.vue'
import AgentTemplatePicker from '@/components/agent/AgentTemplatePicker.vue'
import AgentPresetSelect from '@/components/agent/AgentPresetSelect.vue'
import { useLibrarianChoice } from '@/composables/wiki/use-librarian-choice'
import { useFolderIngest } from '@/composables/wiki/use-folder-ingest'
import { useWikiTargetOptions } from '@/composables/wiki/use-wiki-target-options'
import { useWikiStore } from '@/stores/wiki-store'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { wikiOperationsApi } from '@/api/wiki-operations'

const props = defineProps<{ storageId: string; folder: string }>()
defineEmits([...useDialogPluginComponent.emits])
const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } =
  useDialogPluginComponent()
const { t } = useI18n()
const $q = useQuasar()
const wikis = useWikiStore()
const operations = useWikiOperationsStore()
const wikiId = ref<string | null>(null)
const options = useWikiTargetOptions(() => wikis.wikis)
const { templateId, presetId, template, shownPresetId, presetOptions, choice } =
  useLibrarianChoice(ref(true))
const { busy, error, submit } = useFolderIngest({
  scan: wikiOperationsApi.scan,
  start: operations.startFolderNote,
  scanned({ total, candidates }) {
    if (candidates.length) {
      $q.notify({
        type: 'info',
        message: t('wiki.folderIngest.starting', {
          count: candidates.length,
          total
        })
      })
    } else {
      $q.notify({
        type: 'warning',
        message: t(
          total ? 'wiki.folderIngest.allPublished' : 'wiki.folderIngest.empty'
        )
      })
    }
    onDialogOK()
  },
  finished(counts) {
    $q.notify({
      type: counts.rejected || counts.uncertain ? 'warning' : 'info',
      message: t('wiki.folderIngest.finished', { ...counts })
    })
  }
})
function start() {
  if (wikiId.value && choice.value) {
    void submit(
      {
        storageId: props.storageId,
        folder: props.folder,
        wikiId: wikiId.value
      },
      choice.value
    )
  }
}
</script>

<template>
  <q-dialog
    ref="dialogRef"
    :persistent="busy"
    @show="wikis.refresh()"
    @hide="onDialogHide"
  >
    <FormDialogCard
      :title="t('wiki.folderIngest.title')"
      :cancel-label="t('common.cancel')"
      :submit-label="t('notes.addToWiki')"
      :can-submit="!!wikiId && !!choice"
      :busy="busy"
      :error="error || wikis.listError"
      @submit="start"
      @cancel="onDialogCancel"
    >
      <div class="column q-gutter-y-md">
        <div class="text-body2 text-wrap">{{ folder }}</div>
        <div class="text-caption">{{ t('wiki.folderIngest.saved') }}</div>
        <q-select
          v-model="wikiId"
          dense
          outlined
          emit-value
          map-options
          :options="options"
          :label="t('wiki.folderIngest.wiki')"
          :disable="busy"
        />
        <div class="text-caption">{{ t('wiki.ingest.chooseLibrarian') }}</div>
        <AgentTemplatePicker
          v-model="templateId"
          :label="t('agent.newChat.template')"
          :disable="busy"
        />
        <AgentPresetSelect
          :model-value="shownPresetId"
          :options="presetOptions"
          :disable="busy || !!template"
          @update:model-value="presetId = $event"
        />
      </div>
    </FormDialogCard>
  </q-dialog>
</template>
