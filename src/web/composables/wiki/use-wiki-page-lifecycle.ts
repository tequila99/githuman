import { onBeforeUnmount, onMounted, watch } from 'vue'
import { useServerEvents } from '@/composables/use-server-events'
import type { useWikiStore } from '@/stores/wiki-store'
import type { useWikiGraphStore } from '@/stores/wiki-graph-store'
import { WIKI_REFETCH_WINDOW_MS } from '@/constants/wiki'
import { createEventBatch } from '@/utils/event-batch'
import { isRecord } from '@/utils/guards'

/** Catalog refresh on mount and on the wiki:changed event; the graph follows the same batch. */
export function useWikiPageLifecycle(
  store: ReturnType<typeof useWikiStore>,
  graph: ReturnType<typeof useWikiGraphStore>
) {
  // A null key stands for an event without a wiki: the catalog changed.
  const batch = createEventBatch<string | null>(keys => {
    void store.changed(keys)
    void graph.changed(keys)
  }, WIKI_REFETCH_WINDOW_MS)
  const events = useServerEvents(['wiki:changed'], data => {
    // A call without data is the catch-up after an SSE reconnect: events may be lost.
    if (data === undefined) {
      void graph.catchUp()
      batch.add(null)
      return
    }
    batch.add(
      isRecord(data) && typeof data.wikiId === 'string' ? data.wikiId : null
    )
  })
  // A catalog refresh that succeeded shows which wikis still exist.
  const stopPrune = watch(
    () => store.wikis,
    wikis => {
      if (store.listError === null) graph.prune(wikis.map(item => item.id))
    }
  )
  onMounted(() => void store.refresh())
  onBeforeUnmount(() => {
    // The subscription ends here, so later changes would pass unseen.
    graph.markAllStale()
    stopPrune()
    events.close()
    batch.dispose()
  })
}
