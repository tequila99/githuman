import { Dialog, Notify } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'

export function useWikiOperationCancel() {
  const { t } = useI18n()
  const store = useWikiOperationsStore()
  return (id: string) => {
    Dialog.create({
      title: t('wiki.ingest.cancel'),
      message: t('wiki.ingest.cancelConfirm'),
      cancel: true,
      persistent: true,
      ok: { label: t('wiki.ingest.cancel'), color: 'negative' }
    }).onOk(async () => {
      if (!(await store.cancel(id))) {
        Notify.create({ message: store.error ?? '', color: 'negative' })
      }
    })
  }
}
