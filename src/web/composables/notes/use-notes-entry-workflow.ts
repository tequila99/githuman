import { useNotesSelectionStore } from '@/stores/notes-selection-store'
import { selectionBatchItems } from '@/utils/notes/selection'
import type { NotesBatchItem } from '../../../shared/notes/types.ts'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useNotifyError } from '@/composables/use-notify-error'
import { noteParentPath } from '../../../shared/notes/note-path.ts'
import { nextTick, shallowRef, watch, type Ref } from 'vue'
import { useQuasar, useKeyboardShortcut } from 'quasar'
import type { useNotesStore } from '@/stores/notes-store'
import { provideNoteActions } from '@/composables/notes/use-note-actions'
import { useDeleteNote } from '@/composables/notes/use-delete-note'
import {
  focusedNoteEntry,
  noteActionTarget,
  selectionOwnsAction,
  noteShortcutAllowed
} from '@/utils/notes/entry-actions'

export interface NoteRenameTarget {
  path: string
  folder: boolean
  move: boolean
  items?: NotesBatchItem[]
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
  const selection = useNotesSelectionStore()
  const route = useRoute()
  const $q = useQuasar()
  const { t } = useI18n()
  const notifyError = useNotifyError()
  watch(
    () =>
      JSON.stringify([
        route.name,
        route.params.id,
        route.params.storageId,
        route.query.folder
      ]),
    () => {
      selection.clear()
      const entry =
        route.name === 'note-document'
          ? store.index.entries.find(
              candidate => !candidate.folder && candidate.id === route.params.id
            )
          : null
      if (entry) selection.context(entry.path, store.index.entries)
    },
    { immediate: true }
  )
  watch(
    () => store.index.entries,
    entries => selection.reconcile(entries)
  )
  function group(path: string) {
    return selection.has(path) && selection.selection.items.length > 1
      ? selectionBatchItems(selection.selection, store.index.entries)
      : []
  }
  function confirm(message: string) {
    return new Promise<boolean>(resolve => {
      $q.dialog({ title: t('notes.confirmDeletion'), message, cancel: true })
        .onOk(() => resolve(true))
        .onDismiss(() => resolve(false))
    })
  }
  const renameTarget = shallowRef<NoteRenameTarget | null>(null)
  const deleting = shallowRef(false)
  const deleteNote = useDeleteNote()
  function focusPanel() {
    void nextTick(() => panel.value?.focus({ preventScroll: true }))
  }
  function rename(path: string, folder: boolean, move = false) {
    if (!deleting.value && !renameTarget.value) {
      const items = group(path)
      if (items.length && !move) return
      renameTarget.value = {
        path,
        folder,
        move,
        ...(items.length ? { items } : {})
      }
    }
  }
  async function remove(path: string, folder: boolean) {
    if (deleting.value || renameTarget.value) return
    deleting.value = true
    try {
      const items = group(path)
      if (items.length) {
        if (
          !(await confirm(
            t('notes.deleteItemsConfirm', { count: items.length })
          ))
        ) {
          return
        }
        let result = await store.removeItems(items)
        while (result?.status === 'confirmation-required') {
          if (
            !(await confirm(
              t('notes.deleteItemsContentsConfirm', {
                count: result.count ?? 0
              })
            ))
          ) {
            return
          }
          result = await store.removeItems(items, result.revision)
        }
        if (!result) {
          notifyError(t('notes.deleteFailed'), store.error)
          return
        }
        selection.clear()
        const current = activeFolder.value ?? store.selected
        if (
          !store.selected ||
          items.some(item => item.folder && insideFolder(current, item.path))
        ) {
          await selectFolder(noteParentPath(path))
        }
        return
      }
      const result = await deleteNote(path, folder)
      if (result) selection.clear()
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
    selection.clear()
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
      const focused = focusedNoteEntry(event.target)
      const entry = noteActionTarget(
        store.index.entries,
        activeFolder.value,
        store.selected,
        focused
      )
      // The route watcher puts the open note in the selection, so the
      // selection wins only when the focused element belongs to it.
      const target =
        (event.key === 'Delete' || event.key === 'F6') &&
        selectionOwnsAction(
          selection.selection.items.length,
          focused,
          selection.has
        )
          ? selection.selection.items[0]
          : entry
      if (!target) return
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Delete') {
        void remove(target.path, target.folder)
      } else {
        rename(target.path, target.folder, event.key === 'F6')
      }
    },
    { preventDefault: false }
  )
  useKeyboardShortcut(
    ['Ctrl+KeyA', 'Meta+KeyA'],
    event => {
      if (
        store.loading ||
        deleting.value ||
        renameTarget.value ||
        !noteShortcutAllowed(event, panel.value, true)
      ) {
        return
      }
      const focused = focusedNoteEntry(event.target)
      const inTree =
        event.target instanceof Element &&
        Boolean(event.target.closest('.notes-tree'))
      const folder =
        !inTree && activeFolder.value !== null
          ? activeFolder.value
          : focused
            ? focused.folder
              ? focused.path
              : noteParentPath(focused.path)
            : (activeFolder.value ?? noteParentPath(store.selected))
      event.preventDefault()
      event.stopPropagation()
      selection.all(folder, store.index.entries, inTree)
    },
    { preventDefault: false }
  )
  return { renameTarget, deleting, rename, remove, closeRename, renamed }
}
