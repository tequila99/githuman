import { notesBatchProblem } from '../../../shared/notes/batch.ts'
import { NOTES_BATCH_LIMIT } from '../../../shared/notes/constants.ts'
import type { NotesBatchItem } from '../../../shared/notes/types.ts'
import { noteBasename, noteChildPath } from '../../../shared/notes/note-path.ts'
import type { NoteEntry } from '../../../shared/notes/types.ts'

// A private type prevents file uploads and text drags from moving notes.
export const NOTE_DRAG_TYPE = 'application/x-githuman-note'

export type NoteDragPayload =
  | { kind: 'group'; items: NotesBatchItem[]; storageId: string }
  | { kind: 'note'; id: string; storageId: string }
  | { kind: 'folder'; path: string; storageId: string }

export function parseNoteDrag(value: string): NoteDragPayload | null {
  try {
    const data: unknown = JSON.parse(value)
    if (
      !data ||
      typeof data !== 'object' ||
      !('kind' in data) ||
      !('storageId' in data) ||
      typeof data.storageId !== 'string' ||
      !data.storageId
    ) {
      return null
    }
    if (
      data.kind === 'group' &&
      'items' in data &&
      Array.isArray(data.items) &&
      data.items.length <= NOTES_BATCH_LIMIT
    ) {
      const valid = data.items.every(
        item =>
          item &&
          typeof item === 'object' &&
          typeof item.path === 'string' &&
          typeof item.folder === 'boolean' &&
          (item.id === undefined || typeof item.id === 'string')
      )
      if (!valid || notesBatchProblem(data.items)) return null
      return { kind: 'group', items: data.items, storageId: data.storageId }
    }
    if (
      data.kind === 'note' &&
      'id' in data &&
      typeof data.id === 'string' &&
      data.id
    ) {
      return { kind: 'note', id: data.id, storageId: data.storageId }
    }
    if (
      data.kind === 'folder' &&
      'path' in data &&
      typeof data.path === 'string' &&
      data.path
    ) {
      return { kind: 'folder', path: data.path, storageId: data.storageId }
    }
    return null
  } catch {
    return null
  }
}

export function noteDropTarget(
  payload: NoteDragPayload,
  storageId: string | undefined,
  entries: readonly NoteEntry[],
  folder: string
): { path: string; target: string } | null {
  if (payload.kind === 'group' || payload.storageId !== storageId) return null
  if (folder && !entries.some(entry => entry.folder && entry.path === folder)) {
    return null
  }
  const source = entries.find(entry =>
    payload.kind === 'note'
      ? !entry.folder && entry.id === payload.id
      : entry.folder && entry.path === payload.path
  )
  if (!source) return null
  if (
    source.folder &&
    (folder === source.path || folder.startsWith(source.path + '/'))
  ) {
    return null
  }
  const target = noteChildPath(folder, noteBasename(source.path))
  return target === source.path ? null : { path: source.path, target }
}

export function noteGroupDropTargets(
  payload: NoteDragPayload,
  storageId: string | undefined,
  entries: readonly NoteEntry[],
  folder: string
) {
  if (payload.kind !== 'group' || payload.storageId !== storageId) return null
  const moves = payload.items.map(item => {
    const entry = entries.find(
      candidate =>
        candidate.path === item.path &&
        candidate.folder === item.folder &&
        (item.folder || candidate.id === item.id)
    )
    if (!entry) return null
    return noteDropTarget(
      item.folder
        ? { kind: 'folder', path: item.path, storageId: payload.storageId }
        : { kind: 'note', id: item.id!, storageId: payload.storageId },
      storageId,
      entries,
      folder
    )
  })
  return moves.every(move => move !== null) ? moves : null
}
