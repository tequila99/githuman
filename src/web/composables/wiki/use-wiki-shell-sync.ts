import { onUnmounted } from 'vue'
import { useServerEvents } from '@/composables/use-server-events'
import { useWikiGraphStore } from '@/stores/wiki-graph-store'
import { useWikiStore } from '@/stores/wiki-store'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { useWikiOperationNotices } from '@/composables/wiki/use-wiki-operation-notices'
import { useWikiOperationPoll } from '@/composables/wiki/use-wiki-operation-poll'
import { useWikiPageLifecycle } from '@/composables/wiki/use-wiki-page-lifecycle'
import { createEventBatch } from '@/utils/event-batch'
import { isRecord } from '@/utils/guards'
import { WIKI_REFETCH_WINDOW_MS } from '@/constants/wiki'

/** Wiki data that the whole shell needs on every page: the catalog and the operations. */
export function useWikiShellSync() {
  // The menu lists the wikis on every page, so the catalog refreshes in the shell.
  useWikiPageLifecycle(useWikiStore(), useWikiGraphStore())
  const wikiOperations = useWikiOperationsStore()
  useWikiOperationNotices()
  useWikiOperationPoll()
  void wikiOperations.load()
  // A null key stands for a catch-up that carries no operation id. It needs only
  // the list read, and `changed()` reads the list once for each batch.
  const batch = createEventBatch<string | null>(
    keys => void wikiOperations.changed(keys.filter(key => key !== null)),
    WIKI_REFETCH_WINDOW_MS
  )
  const events = useServerEvents(['wiki:operation'], data => {
    // A catch-up after a reconnect carries no data.
    batch.add(
      isRecord(data) && typeof data.operationId === 'string'
        ? data.operationId
        : null
    )
  })
  onUnmounted(() => {
    events.close()
    batch.dispose()
  })
}
