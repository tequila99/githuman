import { noteParentPath } from '../../../shared/notes/note-path.ts'
import { nextTick, shallowRef, type Ref } from 'vue'
import { useKeyboardShortcut } from 'quasar'
import type { useNotesStore } from '@/stores/notes-store'
import { provideNoteActions } from '@/composables/notes/use-note-actions'
import { useDeleteNote } from '@/composables/notes/use-delete-note'
import {
  focusedNoteEntry,
  noteActionTarget,
  noteShortcutAllowed
} from '@/utils/notes/entry-actions'

export interface NoteRenameTarget {
  path: string
  folder: boolean
  move: boolean
}

interface Options {
  panel: Readonly<Ref<HTMLElement | null>>
  activeFolder: Readonly<Ref<string | null>>
  selectFolder: (path: string) => Promise<unknown>
}

function insideFolder(path: string, folder: string) {
  return path === folder || path.startsWith(folder + '/')
}

/**
 * Runs rename, move and delete for menu and keyboard actions.
 * Only one action can be open at a time, so the dialogs do not overlap.
 */
export function useNotesEntryWorkflow(
  store: ReturnType<typeof useNotesStore>,
  { panel, activeFolder, selectFolder }: Options
) {
  const renameTarget = shallowRef<NoteRenameTarget | null>(null)
  const deleting = shallowRef(false)
  const deleteNote = useDeleteNote()
  function focusPanel() {
    void nextTick(() => panel.value?.focus({ preventScroll: true }))
  }
  function rename(path: string, folder: boolean, move = false) {
    if (!deleting.value && !renameTarget.value) {
      renameTarget.value = { path, folder, move }
    }
  }
  async function remove(path: string, folder: boolean) {
    if (deleting.value || renameTarget.value) return
    deleting.value = true
    try {
      const result = await deleteNote(path, folder)
      if (
        result &&
        folder &&
        (result.removedSelection ||
          (activeFolder.value !== null &&
            insideFolder(activeFolder.value, path)))
      ) {
        await selectFolder(noteParentPath(path))
      }
    } finally {
      deleting.value = false
      focusPanel()
    }
  }
  function closeRename() {
    renameTarget.value = null
    focusPanel()
  }
  function renamed(path: string, target: string) {
    const current = activeFolder.value
    if (current !== null && insideFolder(current, path)) {
      void selectFolder(target + current.slice(path.length))
    }
  }
  provideNoteActions({ rename, remove })
  useKeyboardShortcut(
    ['F2', 'F6', 'Delete'],
    event => {
      if (
        store.loading ||
        deleting.value ||
        renameTarget.value ||
        !noteShortcutAllowed(event, panel.value)
      ) {
        return
      }
      const entry = noteActionTarget(
        store.index.entries,
        activeFolder.value,
        store.selected,
        focusedNoteEntry(event.target)
      )
      if (!entry) return
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Delete') {
        void remove(entry.path, entry.folder)
      } else {
        rename(entry.path, entry.folder, event.key === 'F6')
      }
    },
    { preventDefault: false }
  )
  return { renameTarget, deleting, rename, remove, closeRename, renamed }
}
