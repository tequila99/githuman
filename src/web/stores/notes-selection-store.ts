import { defineStore } from 'pinia'
import { shallowRef } from 'vue'
import { noteParentPath } from '../../shared/notes/note-path.ts'
import type { NoteEntry } from '../../shared/notes/types.ts'
import {
  EMPTY_SELECTION,
  selectionAfterClick,
  selectionItem,
  selectionLevel,
  setAnchor,
  selectAll,
  reconcileSelection,
  type NotesSelection
} from '@/utils/notes/selection'

export const useNotesSelectionStore = defineStore('notes-selection', () => {
  const selection = shallowRef<NotesSelection>({
    ...EMPTY_SELECTION,
    items: []
  })
  const visibleEntries = shallowRef<NoteEntry[] | null>(null)
  function clear() {
    selection.value = { ...EMPTY_SELECTION, items: [] }
  }
  function has(path: string) {
    return selection.value.items.some(item => item.path === path)
  }
  function click(
    path: string,
    entries: NoteEntry[],
    event: MouseEvent,
    filtered = false
  ) {
    const entry = entries.find(item => item.path === path)
    if (!entry) return
    selection.value = selectionAfterClick(
      selection.value,
      selectionItem(entry),
      selectionLevel(
        filtered ? (visibleEntries.value ?? entries) : entries,
        noteParentPath(path)
      ),
      event
    )
  }
  function context(path: string, entries: NoteEntry[]) {
    if (has(path)) return
    const entry = entries.find(item => item.path === path)
    if (entry) selection.value = setAnchor(selectionItem(entry))
  }
  function all(folder: string, entries: NoteEntry[], filtered = false) {
    selection.value = selectAll(
      folder,
      selectionLevel(
        filtered ? (visibleEntries.value ?? entries) : entries,
        folder
      )
    )
  }
  function reconcile(entries: NoteEntry[]) {
    selection.value = reconcileSelection(selection.value, entries)
  }
  return {
    selection,
    visibleEntries,
    clear,
    has,
    click,
    context,
    all,
    reconcile
  }
})
