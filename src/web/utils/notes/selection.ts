import { noteFolderChildren } from '@/utils/note-navigation'
import { noteParentPath } from '../../../shared/notes/note-path.ts'
import type { NotesBatchItem, NoteEntry } from '../../../shared/notes/types.ts'

export interface NotesSelectionItem {
  path: string
  folder: boolean
  /** A note keeps its identity when its path changes. Folders have no identity. */
  id?: string
}

export interface NotesSelection {
  /** Parent folder of every item. An empty string is the root. */
  folder: string
  items: NotesSelectionItem[]
  /** The range of a Shift+click starts here. */
  anchor: NotesSelectionItem | null
}

export const EMPTY_SELECTION: NotesSelection = {
  folder: '',
  items: [],
  anchor: null
}

export function selectionItem(
  entry: Pick<NoteEntry, 'path' | 'folder' | 'id'>
): NotesSelectionItem {
  return entry.folder
    ? { path: entry.path, folder: true }
    : { path: entry.path, folder: false, ...(entry.id ? { id: entry.id } : {}) }
}

/** Lists one level in display order: folders, then notes. */
export function selectionLevel(
  entries: readonly NoteEntry[],
  folder: string
): NotesSelectionItem[] {
  const byPath = new Map(entries.map(entry => [entry.path, entry]))
  return noteFolderChildren([...entries], folder).map(child =>
    selectionItem(
      byPath.get(child.path) ?? { path: child.path, folder: child.folder }
    )
  )
}

function sameItem(a: NotesSelectionItem | null, b: NotesSelectionItem) {
  if (!a || a.folder !== b.folder) return false
  // A note is the same item under a new path; a folder has only its path.
  return a.id && b.id ? a.id === b.id : a.path === b.path
}

function ordered(
  folder: string,
  items: NotesSelectionItem[],
  anchor: NotesSelectionItem | null,
  level: readonly NotesSelectionItem[]
): NotesSelection {
  const rank = new Map(level.map((item, index) => [item.path, index]))
  const sorted = items.toSorted(
    (a, b) => (rank.get(a.path) ?? 0) - (rank.get(b.path) ?? 0)
  )
  return { folder, items: sorted, anchor }
}

function single(item: NotesSelectionItem): NotesSelection {
  return { folder: noteParentPath(item.path), items: [item], anchor: item }
}

/**
 * An item of another folder starts a new selection, as a new click in another
 * Explorer window does. The selection stays inside one level.
 */
function current(
  selection: NotesSelection,
  item: NotesSelectionItem,
  level: readonly NotesSelectionItem[]
): NotesSelection {
  const outside =
    selection.items.length > 0 &&
    (selection.folder !== noteParentPath(item.path) ||
      !level.some(entry => sameItem(entry, item)))
  if (outside) return { ...single(item), items: [] }
  if (
    selection.items.length ||
    (selection.anchor &&
      noteParentPath(selection.anchor.path) === noteParentPath(item.path))
  ) {
    return selection
  }
  return {
    folder: noteParentPath(item.path),
    items: [],
    anchor: null
  }
}

export function isNoteSelectionClick(event: {
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
}): boolean {
  return event.ctrlKey || event.metaKey || event.shiftKey
}

/** A plain click or a context menu on an item outside the selection. */
export function setAnchor(item: NotesSelectionItem): NotesSelection {
  return single(item)
}

export function toggleSelection(
  selection: NotesSelection,
  item: NotesSelectionItem,
  level: readonly NotesSelectionItem[]
): NotesSelection {
  const base = current(selection, item, level)
  const present = base.items.some(entry => sameItem(entry, item))
  const items = present
    ? base.items.filter(entry => !sameItem(entry, item))
    : [...base.items, item]
  return ordered(base.folder, items, item, level)
}

export function rangeSelection(
  selection: NotesSelection,
  item: NotesSelectionItem,
  level: readonly NotesSelectionItem[],
  add: boolean
): NotesSelection {
  const base = current(selection, item, level)
  const start = base.anchor
    ? level.findIndex(entry => sameItem(entry, base.anchor!))
    : -1
  const end = level.findIndex(entry => sameItem(entry, item))
  // A hidden or removed anchor selects the clicked item only.
  if (start < 0 || end < 0) return single(item)
  const range = level.slice(Math.min(start, end), Math.max(start, end) + 1)
  const items = add
    ? [
        ...new Map(
          [...base.items, ...range].map(entry => [entry.path, entry])
        ).values()
      ]
    : range
  return ordered(base.folder, items, base.anchor, level)
}

export function selectAll(
  folder: string,
  level: readonly NotesSelectionItem[]
): NotesSelection {
  return { folder, items: [...level], anchor: level[0] ?? null }
}

/** Keeps the items that the index still has, with their current paths. */
export function reconcileSelection(
  selection: NotesSelection,
  entries: readonly NoteEntry[]
): NotesSelection {
  const items = selection.items.flatMap(item => {
    const entry = item.folder
      ? entries.find(
          candidate => candidate.folder && candidate.path === item.path
        )
      : item.id
        ? entries.find(
            candidate => !candidate.folder && candidate.id === item.id
          )
        : entries.find(
            candidate => !candidate.folder && candidate.path === item.path
          )
    return entry ? [selectionItem(entry)] : []
  })
  if (!items.length) return EMPTY_SELECTION
  const parents = new Set(items.map(item => noteParentPath(item.path)))
  const folder =
    parents.size === 1 ? noteParentPath(items[0]!.path) : selection.folder
  const sameLevel = items.filter(item => noteParentPath(item.path) === folder)
  const anchor = anchorOf(selection, sameLevel)
  return { folder, items: sameLevel, anchor }
}

function anchorOf(selection: NotesSelection, items: NotesSelectionItem[]) {
  return selection.anchor
    ? (items.find(item => sameItem(item, selection.anchor!)) ?? null)
    : null
}

/** Explorer selection rules for one click on an item of the level. */
export function selectionAfterClick(
  selection: NotesSelection,
  item: NotesSelectionItem,
  level: readonly NotesSelectionItem[],
  event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }
): NotesSelection {
  const toggle = event.ctrlKey || event.metaKey
  if (event.shiftKey) {
    return rangeSelection(selection, item, level, toggle)
  }
  if (toggle) return toggleSelection(selection, item, level)
  return setAnchor(item)
}

/** Request items for the selection; notes that the index knows by id only. */
export function selectionBatchItems(
  selection: NotesSelection,
  entries: readonly NoteEntry[]
): NotesBatchItem[] {
  return reconcileSelection(selection, entries).items.flatMap<NotesBatchItem>(
    item =>
      item.folder
        ? [{ path: item.path, folder: true }]
        : item.id
          ? [{ path: item.path, folder: false, id: item.id }]
          : []
  )
}
