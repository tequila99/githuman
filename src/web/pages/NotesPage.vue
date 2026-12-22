<script setup lang="ts">
import { useTemplateRef } from 'vue'
import AppPage from '@/components/AppPage.vue'
import NotesIssues from '@/components/notes/NotesIssues.vue'
import NoteRenameDialog from '@/components/notes/NoteRenameDialog.vue'
import NotesStorageBanners from '@/components/notes/NotesStorageBanners.vue'
import NotesWorkspace from '@/components/notes/NotesWorkspace.vue'
import { useNotesStore } from '@/stores/notes-store'
import { useNotesRouting } from '@/composables/notes/use-notes-routing'
import { useNotesDialogs } from '@/composables/notes/use-notes-dialogs'
import { useNotesPageLifecycle } from '@/composables/notes/use-notes-page-lifecycle'
import { useNotesEntryWorkflow } from '@/composables/notes/use-notes-entry-workflow'
import { notesWriterRecovery } from '@/utils/notes/writer-lock-recovery'
const store = useNotesStore()
const panel = useTemplateRef<HTMLElement>('panel')
const flush = useNotesPageLifecycle(store)
const {
  activeFolder,
  creationFolder,
  paths,
  tags,
  select,
  selectFolder,
  showNote,
  follow,
  viewState,
  restoreView
} = useNotesRouting(store, { flush, panel })
const { create, reload } = useNotesDialogs(store, {
  creationFolder,
  selectFolder,
  showNote
})
const { renameTarget, deleting, closeRename, renamed } = useNotesEntryWorkflow(
  store,
  { panel, activeFolder, selectFolder }
)
function retry() {
  notesWriterRecovery.allowConfirmation()
  void store.refresh()
}
</script>
<template>
  <AppPage>
    <div ref="panel" tabindex="-1" class="notes-page column no-wrap fit">
      <NotesStorageBanners
        :error="store.error"
        :warning="store.index.warning"
        @retry="retry"
      />
      <NotesIssues />
      <NoteRenameDialog
        v-if="renameTarget"
        :key="renameTarget.path"
        :path="renameTarget.path"
        :folder="renameTarget.folder"
        :move="renameTarget.move"
        :items="renameTarget.items ?? []"
        @close="closeRename"
        @renamed="renamed"
      />
      <NotesWorkspace
        :inert="deleting"
        :aria-busy="deleting"
        :entries="store.index.entries"
        :selected="store.selected"
        :active-folder="activeFolder"
        :draft="store.current"
        :paths="paths"
        :tags="tags"
        :loading="store.loading"
        :descriptor="store.descriptor"
        :view-state="viewState"
        @ready="restoreView"
        @select="select"
        @folder="selectFolder"
        @moved="renamed"
        @create="create"
        @change="text => store.edit(store.selected, text)"
        @save="store.save()"
        @reload="reload"
        @copy="create(false, true)"
        @link="follow"
      />
    </div>
  </AppPage>
</template>
<style lang="scss" src="../css/notes.scss"></style>
