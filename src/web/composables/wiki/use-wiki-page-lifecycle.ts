import { onBeforeUnmount, onMounted } from 'vue'
import { useServerEvents } from '@/composables/use-server-events'
import type { useWikiStore } from '@/stores/wiki-store'
import { WIKI_REFETCH_WINDOW_MS } from '@/constants/wiki'
import { createEventBatch } from '@/utils/event-batch'
import { isRecord } from '@/utils/guards'

/** Catalog refresh on mount and on the wiki:changed event. */
export function useWikiPageLifecycle(store: ReturnType<typeof useWikiStore>) {
  // A null key stands for an event without a wiki: the catalog changed.
  const batch = createEventBatch<string | null>(
    keys => void store.changed(keys),
    WIKI_REFETCH_WINDOW_MS
  )
  const events = useServerEvents(['wiki:changed'], data => {
    batch.add(
      isRecord(data) && typeof data.wikiId === 'string' ? data.wikiId : null
    )
  })
  onMounted(() => void store.refresh())
  onBeforeUnmount(() => {
    events.close()
    batch.dispose()
  })
}
