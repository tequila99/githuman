import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'

export function useConfirmRootMove() {
  const $q = useQuasar()
  const { t } = useI18n()
  return (path: string, folder: boolean, count?: number) =>
    new Promise<boolean>(resolve => {
      $q.dialog({
        title: t('notes.confirmMove'),
        message: count
          ? t('notes.moveItemsToRoot', { count })
          : t(folder ? 'notes.moveFolderToRoot' : 'notes.moveNoteToRoot', {
              path
            }),
        ok: { label: t('notes.moveYes') },
        cancel: { label: t('notes.moveNo'), flat: true }
      })
        .onOk(() => resolve(true))
        .onDismiss(() => resolve(false))
    })
}
