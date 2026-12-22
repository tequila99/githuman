import { useNotesSelectionStore } from '@/stores/notes-selection-store'
import { selectionBatchItems } from '@/utils/notes/selection'
import { noteBasename } from '../../../shared/notes/note-path.ts'
import { useEventListener } from 'quasar'
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useNotesStore } from '@/stores/notes-store'
import { useConfirmRootMove } from './use-confirm-root-move'
import { useNotifyError } from '@/composables/use-notify-error'
import {
  NOTE_DRAG_TYPE,
  parseNoteDrag,
  noteDropTarget,
  noteGroupDropTargets,
  type NoteDragPayload
} from '@/utils/notes/drag-drop'

// The browser hides drag data until drop, so dragover reads the payload here.
// The tree and the folder view share it because a drag can cross them.
const active = shallowRef<NoteDragPayload | null>(null)

export function activeNoteDrag(): NoteDragPayload | null {
  return active.value
}

export function useNoteDragDrop(
  onMoved: (path: string, target: string) => void
) {
  const notes = useNotesStore()
  const selection = useNotesSelectionStore()
  const confirmRootMove = useConfirmRootMove()
  const { t } = useI18n()
  const notifyError = useNotifyError()
  const hovered = shallowRef<string | null>(null)
  const busy = shallowRef(false)
  function end() {
    hovered.value = null
    active.value = null
  }
  useEventListener(document, 'dragend', end)
  // A drag whose source node was unmounted mid-flight never sends dragend.
  // Clear the payload at every drag start and drop so it cannot poison the
  // next drag. Our own start() runs after this and sets a fresh payload.
  useEventListener(document, 'dragstart', end, { capture: true })
  useEventListener(document, 'drop', end, { capture: true })
  function start(event: DragEvent, path: string) {
    const entry = notes.index.entries.find(candidate => candidate.path === path)
    if (
      !event.dataTransfer ||
      !entry ||
      (!entry.folder && !entry.id) ||
      !notes.index.storageId
    ) {
      event.preventDefault()
      return
    }
    selection.context(path, notes.index.entries)
    const items = selectionBatchItems(selection.selection, notes.index.entries)
    const payload: NoteDragPayload =
      items.length > 1
        ? { kind: 'group', items, storageId: notes.index.storageId }
        : entry.folder
          ? {
              kind: 'folder',
              path: entry.path,
              storageId: notes.index.storageId
            }
          : { kind: 'note', id: entry.id!, storageId: notes.index.storageId }
    event.stopPropagation()
    event.dataTransfer.effectAllowed = 'copyMove'
    event.dataTransfer.setData(NOTE_DRAG_TYPE, JSON.stringify(payload))
    active.value = payload
  }
  function over(event: DragEvent, folder: string) {
    if (busy.value || !event.dataTransfer?.types.includes(NOTE_DRAG_TYPE)) {
      return
    }
    // A drag from another tab has no local payload, and drop checks it.
    if (
      active.value &&
      !(active.value.kind === 'group' ? noteGroupDropTargets : noteDropTarget)(
        active.value,
        notes.index.storageId,
        notes.index.entries,
        folder
      )
    ) {
      // An outer zone must not accept a drop that this zone refuses.
      event.stopPropagation()
      hovered.value = null
      return
    }
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    hovered.value = folder
  }
  function leave(event: DragEvent) {
    if (
      event.currentTarget instanceof Element &&
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    ) {
      return
    }
    hovered.value = null
  }
  async function drop(event: DragEvent, folder: string) {
    hovered.value = null
    active.value = null
    if (!event.dataTransfer?.types.includes(NOTE_DRAG_TYPE)) return
    event.preventDefault()
    event.stopPropagation()
    if (busy.value) return
    const payload = parseNoteDrag(event.dataTransfer.getData(NOTE_DRAG_TYPE))
    if (!payload) return
    if (payload.kind === 'group') {
      const moves = noteGroupDropTargets(
        payload,
        notes.index.storageId,
        notes.index.entries,
        folder
      )
      if (!moves) return
      busy.value = true
      try {
        if (
          !folder &&
          !(await confirmRootMove('', false, payload.items.length))
        ) {
          return
        }
        if (await notes.moveItems(payload.items, folder)) {
          selection.clear()
          for (const move of moves) onMoved(move.path, move.target)
        } else {
          notifyError(t('notes.moveFailed'), notes.error)
        }
      } catch (error) {
        notifyError(t('notes.moveFailed'), error)
      } finally {
        busy.value = false
      }
      return
    }
    const move = noteDropTarget(
      payload,
      notes.index.storageId,
      notes.index.entries,
      folder
    )
    if (!move) return
    busy.value = true
    try {
      if (
        !folder &&
        !(await confirmRootMove(move.path, payload.kind === 'folder'))
      ) {
        return
      }
      if (
        !(await notes.rename(
          move.path,
          noteBasename(move.path),
          payload.kind === 'folder',
          move.target,
          payload.kind === 'note' ? payload.id : undefined,
          true
        ))
      ) {
        notifyError(t('notes.moveFailed'), notes.error)
      } else {
        onMoved(move.path, move.target)
      }
    } catch (error) {
      notifyError(t('notes.moveFailed'), error)
    } finally {
      busy.value = false
    }
  }
  return {
    hovered,
    start,
    over,
    leave,
    drop,
    end
  }
}
