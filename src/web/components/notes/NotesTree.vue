<script setup lang="ts">
import { useNotesSelectionStore } from '@/stores/notes-selection-store'
import { isNoteSelectionClick } from '@/utils/notes/selection'
import { mdiFileOutline, mdiFolderOpenOutline, mdiFolderOutline } from '@mdi/js'
import { watch, nextTick, useTemplateRef, computed } from 'vue'
import type { QTree } from 'quasar'
import NoteContextMenu from './NoteContextMenu.vue'
import { noteParentPath } from '../../../shared/notes/note-path.ts'
import { useNoteDragDrop } from '@/composables/notes/use-note-drag-drop'
import { useNotesTree } from '@/composables/notes/use-notes-tree'
import { useI18n } from 'vue-i18n'
import { useAppTheme } from '@/composables/use-app-theme'
import NotesRootButton from './NotesRootButton.vue'
import NotesTreeToolbar from './NotesTreeToolbar.vue'
import type { NoteEntry } from '../../../shared/notes/types.ts'
const props = defineProps<{ entries: NoteEntry[]; selected: string }>()
const emit = defineEmits<{
  select: [path: string]
  folder: [path: string]
  create: [folder: boolean]
  moved: [path: string, target: string]
}>()
const selection = useNotesSelectionStore()
const { t } = useI18n()
const drag = useNoteDragDrop((path, target) => emit('moved', path, target))
const { isDark } = useAppTheme()
const {
  query,
  filter,
  nodes,
  filtering,
  visibleExpanded,
  entryByPath,
  reveal
} = useNotesTree(() => props.entries)
const filteredPaths = computed(() => {
  const paths = new Set<string>()
  function visit(items: typeof nodes.value) {
    for (const node of items) {
      paths.add(node.id)
      visit(node.children)
    }
  }
  visit(nodes.value)
  return paths
})
watch([query, filter], () => selection.clear())
watch(
  filteredPaths,
  paths => {
    selection.visibleEntries = props.entries.filter(entry =>
      paths.has(entry.path)
    )
  },
  { immediate: true }
)
function click(event: MouseEvent, path: string) {
  selection.click(path, props.entries, event, true)
  if (isNoteSelectionClick(event)) {
    event.preventDefault()
    event.stopPropagation()
    const header = (event.currentTarget as HTMLElement).closest<HTMLElement>(
      '.q-tree__node-header'
    )
    header?.focus({ preventScroll: true })
  }
}
const tree = useTemplateRef<QTree>('tree')
const selectedHidden = computed(
  () =>
    Boolean(props.selected) &&
    Boolean(entryByPath.value.get(props.selected)) &&
    !tree.value?.getNodeByKey(props.selected)
)
watch(
  () => props.selected,
  async path => {
    reveal(path)
    await nextTick()
    tree.value?.scrollTo(path)
  },
  { immediate: true }
)
// A drop on a note row goes to the parent folder, as the folder view does.
// The root zone stays on the list itself, not on the whole aside.
function dropFolder(node: { id: string; folder: boolean }): string {
  return node.folder ? node.id : noteParentPath(node.id)
}
function select(path: string | null) {
  if (!path) return
  const entry = entryByPath.value.get(path)
  if (entry && !entry.folder) {
    emit('select', path)
  } else {
    emit('folder', path)
  }
}
</script>
<template>
  <aside class="notes-tree column no-wrap">
    <NotesTreeToolbar
      v-model:query="query"
      v-model:filter="filter"
      :entries="entries"
      @create="folder => emit('create', folder)"
    >
      <template #start>
        <span
          class="note-drop-zone"
          :class="{ 'note-drop-active': drag.hovered.value === '' }"
          @dragover="drag.over($event, '')"
          @dragleave="drag.leave"
          @drop="drag.drop($event, '')"
          ><NotesRootButton @click="emit('folder', '')"
        /></span>
      </template>
    </NotesTreeToolbar>
    <q-separator />
    <q-tree
      ref="tree"
      virtual-scroll
      class="notes-tree-list col scroll q-px-md q-py-xs note-drop-zone"
      :class="{ 'note-drop-active': drag.hovered.value === '' }"
      @dragover="drag.over($event, '')"
      @dragleave="drag.leave"
      @drop="drag.drop($event, '')"
      :dark="isDark"
      :text-color="isDark ? 'grey-3' : 'dark'"
      :nodes="nodes"
      node-key="id"
      :selected="selected"
      no-selection-unset
      v-model:expanded="visibleExpanded"
      @update:selected="select"
    >
      <template #default-header="{ node, expanded }">
        <div
          class="notes-tree-header row items-center no-wrap q-gutter-x-xs note-drop-zone"
          :class="{
            'note-drop-active': node.folder && drag.hovered.value === node.id,
            'is-selected': selection.has(node.id)
          }"
          :aria-selected="selection.has(node.id)"
          @click.capture="click($event, node.id)"
          @contextmenu="selection.context(node.id, entries)"
          :data-note-path="node.id"
          :data-note-folder="String(node.folder)"
          draggable="true"
          @dragstart="drag.start($event, node.id)"
          @dragend="drag.end"
          @dragover="drag.over($event, dropFolder(node))"
          @dragleave="drag.leave($event)"
          @drop="drag.drop($event, dropFolder(node))"
        >
          <q-icon
            :name="
              node.folder
                ? expanded
                  ? mdiFolderOpenOutline
                  : mdiFolderOutline
                : mdiFileOutline
            "
            class="app-icon-neutral"
            size="xs"
          />
          <span class="notes-tree-label ellipsis">{{ node.label }}</span>
          <NoteContextMenu :path="node.id" :folder="node.folder" />
        </div>
      </template>
    </q-tree>
    <p v-if="selectedHidden" class="text-caption text-grey">{{
      t('notes.selectedHidden')
    }}</p>
    <p v-if="!nodes.length" class="text-grey">{{
      t(filtering ? 'notes.noMatches' : 'notes.empty')
    }}</p>
  </aside>
</template>
<style scoped>
.notes-tree {
  flex: 1;
  min-height: 0;
  min-width: 0;
  border-right: 1px solid var(--app-divider);
}
.notes-tree-list {
  min-height: 0;
}
.notes-tree-header {
  min-width: 0;
  flex: 1;
}
.notes-tree-label {
  min-width: 0;
}
.notes-tree :deep(.q-tree__node-header:focus-visible) {
  outline: 2px solid var(--q-primary);
  outline-offset: -2px;
}
</style>
