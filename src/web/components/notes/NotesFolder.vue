<script setup lang="ts">
import { useNotesSelectionStore } from '@/stores/notes-selection-store'
import { isNoteSelectionClick } from '@/utils/notes/selection'
import AddButton from '@/components/buttons/AddButton.vue'
import {
  mdiArrowUp,
  mdiFileOutline,
  mdiFolderOutline,
  mdiFolderPlusOutline
} from '@mdi/js'
import { noteParentPath } from '../../../shared/notes/note-path.ts'
import NoteContextMenu from './NoteContextMenu.vue'
import { useNoteDragDrop } from '@/composables/notes/use-note-drag-drop'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { NoteEntry } from '../../../shared/notes/types.ts'
import { noteFolderChildren } from '@/utils/note-navigation'

import NotesFolderEmpty from './NotesFolderEmpty.vue'
import FolderContent from '@/components/folders/FolderContent.vue'
import NotesFolderCreateFab from './NotesFolderCreateFab.vue'

const props = defineProps<{ entries: NoteEntry[]; folder: string }>()
const emit = defineEmits<{
  select: [path: string]
  folder: [path: string]
  create: [folder: boolean]
  moved: [path: string, target: string]
}>()
const selection = useNotesSelectionStore()
const { t } = useI18n()
const drag = useNoteDragDrop((path, target) => emit('moved', path, target))
const parent = computed(() => noteParentPath(props.folder))
const children = computed(() => noteFolderChildren(props.entries, props.folder))
function click(event: Event, path: string, folder: boolean) {
  if (!(event instanceof MouseEvent)) return
  selection.click(path, props.entries, event)
  if (isNoteSelectionClick(event)) return
  if (folder) {
    emit('folder', path)
  } else {
    emit('select', path)
  }
}
</script>

<template>
  <section
    class="notes-folder col column no-wrap note-drop-zone"
    :class="{ 'note-drop-active': drag.hovered.value === folder }"
    @dragover="drag.over($event, folder)"
    @dragleave="drag.leave"
    @drop="drag.drop($event, folder)"
  >
    <div class="notes-folder-path q-pa-lg row items-center q-gutter-sm">
      <q-btn
        v-if="folder"
        flat
        round
        dense
        color="grey-7"
        :icon="mdiArrowUp"
        class="app-icon-control note-drop-zone"
        :class="{ 'note-drop-active': drag.hovered.value === parent }"
        :aria-label="t('notes.parentFolder')"
        @click="emit('folder', parent)"
        @dragover="drag.over($event, parent)"
        @dragleave="drag.leave"
        @drop="drag.drop($event, parent)"
      />
      <span>{{ folder || t('notes.root') }}</span>
    </div>
    <FolderContent v-if="children.length">
      <q-btn
        v-for="child in children"
        :key="child.path"
        flat
        no-caps
        class="folder-item notes-folder-item note-drop-zone"
        :class="{
          'note-drop-active': child.folder && drag.hovered.value === child.path,
          'is-selected': selection.has(child.path)
        }"
        :aria-selected="selection.has(child.path)"
        @contextmenu="selection.context(child.path, entries)"
        :data-note-path="child.path"
        :data-note-folder="String(child.folder)"
        draggable="true"
        @dragstart="drag.start($event, child.path)"
        @dragend="drag.end"
        @dragover="child.folder && drag.over($event, child.path)"
        @dragleave="child.folder && drag.leave($event)"
        @drop="child.folder && drag.drop($event, child.path)"
        @click="click($event, child.path, child.folder)"
      >
        <NoteContextMenu :path="child.path" :folder="child.folder" />
        <span class="column items-center full-width">
          <q-icon
            :name="child.folder ? mdiFolderOutline : mdiFileOutline"
            class="app-icon-neutral q-mb-sm"
            size="72px"
          />
          <span class="folder-name notes-folder-name">{{ child.label }}</span>
        </span>
      </q-btn>
    </FolderContent>
    <NotesFolderEmpty v-else>
      <template #title>{{ folder || t('notes.root') }}</template>
      {{ t('notes.folderEmpty') }}
      <template #actions>
        <AddButton
          :label="t('notes.newNote')"
          @click="emit('create', false)"
          :dense="false"
        />
        <q-btn
          class="app-icon-control"
          flat
          no-caps
          :icon="mdiFolderPlusOutline"
          :label="t('notes.newFolder')"
          @click="emit('create', true)"
        />
      </template>
    </NotesFolderEmpty>
    <NotesFolderCreateFab @create="emit('create', $event)" />
  </section>
</template>

<style scoped>
.notes-folder {
  position: relative;
  min-width: 0;
  min-height: 0;
}
.notes-folder-path {
  overflow-wrap: anywhere;
  max-width: 100%;
  font-weight: 400;
}
</style>
