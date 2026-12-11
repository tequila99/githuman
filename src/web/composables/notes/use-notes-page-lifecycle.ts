import { onMounted, onBeforeUnmount } from 'vue'
import { useEventListener, useQuasar } from 'quasar'
import { onBeforeRouteLeave } from 'vue-router'
import type { useNotesStore } from '@/stores/notes-store'
import { useNoteAutosave } from '@/composables/use-note-autosave'
import { useServerEvents } from '@/composables/use-server-events'
import NoteUnsavedDialog from '@/components/notes/NoteUnsavedDialog.vue'

// What the user chose for a draft that navigation could not save.
type UnsavedChoice = 'keep' | 'discard'

export function useNotesPageLifecycle(store: ReturnType<typeof useNotesStore>) {
  const autosave = useNoteAutosave()
  const $q = useQuasar()
  /**
   * A failed save must not trap the user on the note.
   * The user can stay, keep the draft in memory and leave, or discard it.
   */
  async function flush(): Promise<boolean> {
    if (await autosave()) return true
    const path = store.selectedId
    const draft = store.current
    if (!draft) return true
    return new Promise<boolean>(resolve => {
      $q.dialog({
        component: NoteUnsavedDialog,
        componentProps: { path: draft.path, error: draft.error }
      })
        .onOk((choice: UnsavedChoice) => {
          if (choice === 'discard') {
            store.discard(path)
          } else {
            store.keep(path)
          }
          resolve(true)
        })
        .onCancel(() => resolve(false))
    })
  }
  const events = useServerEvents(['notes:changed'], () => {
    void store.refresh()
  })
  useEventListener(window, 'beforeunload', (event: BeforeUnloadEvent) => {
    if (
      !Object.values(store.drafts).some(draft => draft.text !== draft.saved)
    ) {
      return
    }
    event.preventDefault()
    event.returnValue = ''
  })
  onMounted(() => {
    void store.refresh()
  })
  onBeforeUnmount(events.close)
  onBeforeRouteLeave(async () => await flush())
  return flush
}
