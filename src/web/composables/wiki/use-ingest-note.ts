import { notesApi } from '@/api/notes'
import { useNotesStore } from '@/stores/notes-store'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'

/** Saves the note and opens the ingest dialog with its stable identity. */
export function useIngestNote() {
  const notes = useNotesStore()
  const operations = useWikiOperationsStore()
  return async (path: string) => {
    if (!(await notes.save(path))) return
    const note = await notesApi.read(path)
    if (!note.id || !note.storageId) return
    operations.open({
      storageId: note.storageId,
      noteId: note.id,
      path: note.path
    })
  }
}
