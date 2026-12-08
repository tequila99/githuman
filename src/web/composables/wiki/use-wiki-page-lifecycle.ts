import { onBeforeUnmount, onMounted } from 'vue'
import { useServerEvents } from '@/composables/use-server-events'
import type { useWikiStore } from '@/stores/wiki-store'
import { isRecord } from '@/utils/guards'

/** Catalog refresh on mount and on the wiki:changed event. */
export function useWikiPageLifecycle(store: ReturnType<typeof useWikiStore>) {
  const events = useServerEvents(['wiki:changed'], data => {
    const id =
      isRecord(data) && typeof data.wikiId === 'string'
        ? data.wikiId
        : undefined
    void store.changed(id)
  })
  onMounted(() => void store.refresh())
  onBeforeUnmount(() => events.close())
}
