<script setup lang="ts">
import { computed } from 'vue'
import { useNotesSelectionStore } from '@/stores/notes-selection-store'
import {
  mdiBookPlusOutline,
  mdiFolderMoveOutline,
  mdiPencilOutline,
  mdiTrashCanOutline
} from '@mdi/js'
import { useQuasar } from 'quasar'
import { useNotesStore } from '@/stores/notes-store'
import WikiFolderIngestDialog from '@/components/wiki/WikiFolderIngestDialog.vue'
import { useAgentStore } from '@/stores/agent-store'
import { ADD_TO_CHAT_ICON } from '@/utils/agent-icon'
import { useNoteActions } from '@/composables/notes/use-note-actions'
import { useI18n } from 'vue-i18n'
import { useAddNoteToAgent } from '@/composables/notes/use-add-note-to-agent'
import { useIngestNote } from '@/composables/wiki/use-ingest-note'
const props = defineProps<{ path: string; folder: boolean }>()
const selection = useNotesSelectionStore()
const group = computed(
  () => selection.has(props.path) && selection.selection.items.length > 1
)
const { t } = useI18n()
const actions = useNoteActions()
const addToAgent = useAddNoteToAgent()
const ingest = useIngestNote()
const agent = useAgentStore()
const notes = useNotesStore()
const $q = useQuasar()
function ingestFolder(folder: string) {
  const { storageId, entries } = notes.index
  if (
    storageId &&
    entries.some(entry => entry.folder && entry.path === folder)
  ) {
    $q.dialog({
      component: WikiFolderIngestDialog,
      componentProps: { storageId, folder }
    })
  }
}
</script>
<template>
  <q-menu
    context-menu
    touch-position
    @before-show="selection.context(path, notes.index.entries)"
  >
    <q-list dense style="min-width: 160px">
      <q-item
        clickable
        :disable="group"
        v-close-popup
        @click="actions.rename(path, folder)"
      >
        <q-item-section side class="q-pr-sm"
          ><q-icon class="app-icon-neutral" :name="mdiPencilOutline" size="xs"
        /></q-item-section>
        <q-item-section>{{ t('notes.rename') }}</q-item-section>
      </q-item>
      <q-item
        clickable
        v-close-popup
        @click="actions.rename(path, folder, true)"
      >
        <q-item-section side class="q-pr-sm"
          ><q-icon
            class="app-icon-neutral"
            :name="mdiFolderMoveOutline"
            size="xs"
        /></q-item-section>
        <q-item-section>{{ t('notes.move') }}</q-item-section>
      </q-item>
      <q-item
        v-if="!folder && agent.enabled"
        :disable="group"
        clickable
        v-close-popup
        @click="addToAgent(path)"
      >
        <q-item-section side class="q-pr-sm"
          ><q-icon class="app-icon-neutral" :name="ADD_TO_CHAT_ICON" size="xs"
        /></q-item-section>
        <q-item-section>{{ t('notes.addToAgent') }}</q-item-section>
      </q-item>
      <q-item
        v-if="agent.enabled && (!folder || notes.index.storageId)"
        :disable="group"
        clickable
        v-close-popup
        @click="folder ? ingestFolder(path) : ingest(path)"
      >
        <q-item-section side class="q-pr-sm"
          ><q-icon
            class="app-icon-neutral"
            :name="mdiBookPlusOutline"
            size="xs"
        /></q-item-section>
        <q-item-section>{{ t('notes.addToWiki') }}</q-item-section>
      </q-item>
      <q-item clickable v-close-popup @click="actions.remove(path, folder)">
        <q-item-section side class="q-pr-sm"
          ><q-icon
            class="app-icon-neutral"
            :name="mdiTrashCanOutline"
            size="xs"
        /></q-item-section>
        <q-item-section>{{ t('notes.delete') }}</q-item-section>
      </q-item>
    </q-list>
  </q-menu>
</template>
