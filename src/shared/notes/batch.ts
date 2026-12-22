import { isUuid } from '../utils/is-uuid.ts'
import { NOTES_BATCH_LIMIT } from './constants.ts'
import { noteParentPath } from './note-path.ts'
import type { NotesBatchItem } from './types.ts'

/**
 * Checks the shape of a group before any disk access. The entries must share one
 * parent, because one group operation fixes one level of the notes tree.
 */
export function notesBatchProblem(
  items: readonly NotesBatchItem[]
): string | null {
  if (items.length > NOTES_BATCH_LIMIT) return 'The group is too large.'
  if (!items.length) return 'The group is empty.'
  if (new Set(items.map(item => item.path)).size !== items.length) {
    return 'The group repeats an entry.'
  }
  const parent = noteParentPath(items[0]!.path)
  for (const item of items) {
    if (noteParentPath(item.path) !== parent) {
      return 'The entries must be in one folder.'
    }
    if (item.folder ? item.id !== undefined : !isUuid(item.id)) {
      return 'Invalid entry identity.'
    }
  }
  return null
}
