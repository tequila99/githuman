import { watch, onBeforeUnmount } from 'vue'
import { useTimeout } from 'quasar'
import { useNotesStore } from '@/stores/notes-store'

// A short pause combines adjacent keystrokes into one disk write.
const SAVE_DELAY_MS = 500
export function useNoteAutosave() {
  const store = useNotesStore()
  const { registerTimeout, removeTimeout } = useTimeout()
  watch(
    () => store.current?.text,
    () => {
      const path = store.selectedId
      // A kept draft is sent again only after the next edit.
      registerTimeout(() => {
        void store.settle(path, false)
      }, SAVE_DELAY_MS)
    }
  )
  onBeforeUnmount(() => {
    removeTimeout()
    void store.settle(undefined, false)
  })
  // Navigation flushes are background saves, not an explicit retry.
  return async () => {
    removeTimeout()
    return store.settle(undefined, false)
  }
}
