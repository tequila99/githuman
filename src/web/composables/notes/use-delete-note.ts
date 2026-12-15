import { noteParentPath } from '../../../shared/notes/note-path.ts'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { useNotesStore } from '@/stores/notes-store'
import { useNotifyError } from '@/composables/use-notify-error'

export function useDeleteNote() {
  const $q = useQuasar()
  const notes = useNotesStore()
  const router = useRouter()
  const route = useRoute()
  const { t } = useI18n()
  const notifyError = useNotifyError()
  function confirm(message: string) {
    return new Promise<boolean>(resolve => {
      $q.dialog({ title: t('notes.confirmDeletion'), message, cancel: true })
        .onOk(() => resolve(true))
        .onCancel(() => resolve(false))
    })
  }
  return async (path: string, folder = false) => {
    const expectedId = notes.index.entries.find(
      entry => entry.path === path && !entry.folder
    )?.id
    const storageId = notes.index.storageId
    if (!folder && (!expectedId || !storageId)) {
      notifyError(t('notes.deleteFailed'), t('notes.entryUnavailable'))
      return false
    }
    if (
      !(await confirm(
        t(folder ? 'notes.deleteFolderConfirm' : 'notes.deleteNoteConfirm', {
          path
        })
      ))
    ) {
      return false
    }
    if (folder) {
      let result = await notes.removeFolder(path)
      while (result?.status === 'confirmation-required') {
        // A stale revision of a folder that is now empty also needs a new confirmation.
        const message = result.count
          ? t(
              'notes.deleteNonemptyFolderConfirm',
              { path, count: result.count },
              result.count
            )
          : t('notes.deleteFolderConfirm', { path })
        if (!(await confirm(message))) return false
        result = await notes.removeFolder(path, result.revision)
      }
      if (!result) {
        notifyError(t('notes.deleteFailed'), notes.error)
        return false
      }
      return { removedSelection: result.removedSelection }
    }
    if (!(await notes.remove(path, expectedId, storageId))) {
      notifyError(t('notes.deleteFailed'), notes.error)
      return false
    }
    const selected =
      route.name === 'note-document' &&
      route.params.id === expectedId &&
      route.params.storageId === storageId
    if (selected && !notes.selectedId) {
      await router.replace({
        name: 'notes',
        query: { folder: noteParentPath(path) }
      })
    }
    return { removedSelection: selected && !notes.selectedId }
  }
}
