import { shallowRef } from 'vue'
import { useQuasar } from 'quasar'
import type { useWikiStore } from '@/stores/wiki-store'
import { errorMessage } from '@/utils/error-message'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import type { WikiCheck } from '@/api/types'
import { useWikiStartNotice } from './use-wiki-operation-notices'

/** Structure check state of the wiki page. The catalog dialogs live in the layout. */
export function useWikiDialogs(store: ReturnType<typeof useWikiStore>) {
  const $q = useQuasar()
  const operations = useWikiOperationsStore()
  const notifyStarted = useWikiStartNotice()
  const checking = shallowRef(false)
  const checkResult = shallowRef<WikiCheck | null>(null)
  const checkOpen = shallowRef(false)
  const linting = shallowRef(false)
  const reportOpen = shallowRef(false)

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

  /** A lint runs a librarian in the background. The menu shows its progress. */
  async function lint() {
    const id = store.wikiId
    if (!id || linting.value) return
    linting.value = true
    try {
      const started = await operations.startLint(id)
      if (started.state !== 'awaiting_choice') notifyStarted(started)
    } catch (err) {
      $q.notify({ type: 'negative', message: errorMessage(err) })
    } finally {
      linting.value = false
    }
  }

  return {
    checking,
    checkResult,
    checkOpen,
    check,
    linting,
    reportOpen,
    lint
  }
}
