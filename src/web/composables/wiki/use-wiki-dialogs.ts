import { shallowRef } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import type { useWikiStore } from '@/stores/wiki-store'
import { errorMessage } from '@/utils/error-message'
import type { WikiCheck } from '@/api/types'

/** Dialog state and page-level actions of the wiki section. */
export function useWikiDialogs(store: ReturnType<typeof useWikiStore>) {
  const $q = useQuasar()
  const { t } = useI18n()
  const router = useRouter()
  const createOpen = shallowRef(false)
  const settingsOpen = shallowRef(false)
  const deleteOpen = shallowRef(false)
  const checking = shallowRef(false)
  const checkResult = shallowRef<WikiCheck | null>(null)
  const checkOpen = shallowRef(false)

  async function check() {
    const id = store.wikiId
    if (!id || checking.value) return
    checking.value = true
    try {
      checkResult.value = await store.check(id)
      checkOpen.value = true
    } catch (err) {
      $q.notify({ type: 'negative', message: errorMessage(err) })
    } finally {
      checking.value = false
    }
  }
  function deleted() {
    $q.notify({ type: 'positive', message: t('wiki.deleted') })
    void router.push({ name: 'wiki' })
  }

  return {
    createOpen,
    settingsOpen,
    deleteOpen,
    checking,
    checkResult,
    checkOpen,
    check,
    deleted
  }
}
