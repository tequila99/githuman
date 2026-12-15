import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useNotesStore } from '@/stores/notes-store'
import { useAddAgentContext } from '@/composables/use-add-agent-context'
import { useNoteAgentContext } from './use-add-note-to-agent'
import { activeNoteDrag } from './use-note-drag-drop'
import { NOTE_DRAG_TYPE, parseNoteDrag } from '@/utils/notes/drag-drop'

export function useNoteChatDrop(target: () => string | null) {
  const notes = useNotesStore()
  const add = useAddAgentContext()
  const context = useNoteAgentContext()
  const { t } = useI18n()
  const hovered = shallowRef(false)

  function over(event: DragEvent) {
    if (!target() || !event.dataTransfer?.types.includes(NOTE_DRAG_TYPE)) {
      return
    }
    // A drag from another tab has no local payload, and drop checks it.
    const local = activeNoteDrag()
    if (
      local &&
      (local.kind !== 'note' || local.storageId !== notes.index.storageId)
    ) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'copy'
    hovered.value = true
  }

  function leave(event: DragEvent) {
    if (
      event.currentTarget instanceof Element &&
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    ) {
      return
    }
    hovered.value = false
  }

  async function drop(event: DragEvent) {
    hovered.value = false
    if (!event.dataTransfer?.types.includes(NOTE_DRAG_TYPE)) return
    event.preventDefault()
    event.stopPropagation()
    const chatId = target()
    if (!chatId) return
    const payload = parseNoteDrag(event.dataTransfer.getData(NOTE_DRAG_TYPE))
    if (
      payload?.kind !== 'note' ||
      payload.storageId !== notes.index.storageId
    ) {
      return
    }
    const entry = notes.index.entries.find(
      note => !note.folder && note.id === payload.id
    )
    if (!entry) return
    await add(async () => {
      const item = await context(entry.path)
      if (
        item.kind !== 'note' ||
        item.noteId !== payload.id ||
        item.storageId !== payload.storageId
      ) {
        throw new Error(t('notes.noteMoved'))
      }
      return item
    }, chatId)
  }

  return { hovered, over, leave, drop }
}
