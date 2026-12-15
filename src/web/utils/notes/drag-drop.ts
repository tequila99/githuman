import { noteBasename, noteChildPath } from '../../../shared/notes/note-path.ts'
import type { NoteEntry } from '../../../shared/notes/types.ts'

// A private type prevents file uploads and text drags from moving notes.
export const NOTE_DRAG_TYPE = 'application/x-githuman-note'

export type NoteDragPayload =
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
  if (payload.storageId !== storageId) return null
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
