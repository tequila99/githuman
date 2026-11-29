import NoteCreateDialog from '@/components/notes/NoteCreateDialog.vue'
import {
  freeNoteName,
  noteCreationPath,
  validNoteEntryName
} from '@/utils/notes/entry-name'
import { toValue, type MaybeRefOrGetter } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import type { useNotesStore } from '@/stores/notes-store'

type DialogStore = Pick<
  ReturnType<typeof useNotesStore>,
  'index' | 'selected' | 'folder' | 'create' | 'saveCopy' | 'reloadDisk'
>

export function useNotesDialogs(
  store: DialogStore,
  options: {
    creationFolder: MaybeRefOrGetter<string>
    selectFolder: (path: string) => Promise<void>
    showNote: () => void | Promise<void>
  }
) {
  const $q = useQuasar()
  const { t } = useI18n()
  function defaultName(parent: string, copy: boolean) {
    const source = store.selected.split('/').pop()?.replace(/\.md$/i, '')
    const base =
      copy && source
        ? t('notes.copyName', { name: source })
        : t('notes.defaultName')
    return freeNoteName(
      base,
      parent,
      store.index.entries.map(entry => entry.path)
    )
  }
  function create(folder: boolean, copy = false) {
    const parent = toValue(options.creationFolder)
    $q.dialog({
      component: NoteCreateDialog,
      componentProps: {
        folder,
        copy,
        defaultName: folder ? '' : defaultName(parent, copy),
        title: t(
          folder ? 'notes.newFolder' : copy ? 'notes.saveCopy' : 'notes.newNote'
        ),
        message: t(folder ? 'notes.folderNameHint' : 'notes.noteNameHint', {
          folder: parent || t('notes.root')
        })
      }
    }).onOk(async (name: string) => {
      if (!validNoteEntryName(name)) return
      const target = noteCreationPath(parent, name, folder)
      if (folder) {
        await store.folder(target)
        if (
          store.index.entries.some(
            entry => entry.folder && entry.path === target
          )
        ) {
          await options.selectFolder(target)
        }
      } else if (copy) {
        if (await store.saveCopy(target)) await options.showNote()
      } else {
        if (await store.create(target)) await options.showNote()
      }
    })
  }
  function reload() {
    $q.dialog({
      title: t('notes.loadDisk'),
      message: t('notes.discard'),
      cancel: true
    }).onOk(() => {
      void store.reloadDisk()
    })
  }
  return { create, reload }
}
