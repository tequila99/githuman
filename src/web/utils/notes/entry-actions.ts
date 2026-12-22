import { noteParentPath } from '../../../shared/notes/note-path.ts'
import type { NoteEntry } from '../../../shared/notes/types.ts'

// The tree moves focus to the Quasar node header, which contains the marked element.
const TREE_NODE_HEADER = '.q-tree__node-header'

export function noteFolderOptions(
  entries: readonly NoteEntry[],
  path: string,
  folder: boolean,
  rootLabel: string
) {
  return [
    '',
    ...entries.filter(entry => entry.folder).map(entry => entry.path)
  ].map(value => ({
    value,
    label: value || rootLabel,
    disable:
      (folder && (value === path || value.startsWith(path + '/'))) ||
      value === noteParentPath(path)
  }))
}

export interface NoteEntryRef {
  path: string
  folder: boolean
}

/** Finds the tree node or folder card that has the keyboard focus. */
export function focusedNoteEntry(
  target: EventTarget | null
): NoteEntryRef | null {
  if (!(target instanceof Element)) return null
  const element =
    target.closest<HTMLElement>('[data-note-path]') ??
    (target.matches(TREE_NODE_HEADER)
      ? target.querySelector<HTMLElement>('[data-note-path]')
      : null)
  const path = element?.dataset.notePath
  return path === undefined
    ? null
    : { path, folder: element?.dataset.noteFolder === 'true' }
}

/**
 * The focused entry has priority over the open folder and the selected note.
 * Thus a key on a note card does not act on the folder that contains it.
 */
export function noteActionTarget(
  entries: readonly NoteEntry[],
  activeFolder: string | null,
  selected: string,
  focused: NoteEntryRef | null = null
) {
  const target = focused ?? {
    path: activeFolder ?? selected,
    folder: activeFolder !== null
  }
  if (!target.path) return null
  return (
    entries.find(
      entry =>
        entry.path === target.path &&
        (target.folder
          ? entry.folder
          : !entry.folder && entry.presence === 'present')
    ) ?? null
  )
}

/**
 * The route watcher puts the open note in the selection.
 * Thus a multi-selection wins only when the focused entry belongs to it.
 */
export function selectionOwnsAction(
  selectedCount: number,
  focused: NoteEntryRef | null,
  isSelected: (path: string) => boolean
) {
  return selectedCount > 1 && (!focused || isSelected(focused.path))
}

export function noteShortcutAllowed(
  event: KeyboardEvent,
  panel: HTMLElement | null,
  allowCommand = false
): boolean {
  const target = event.target
  return (
    !event.defaultPrevented &&
    !event.repeat &&
    !event.isComposing &&
    (allowCommand || !event.ctrlKey) &&
    !event.altKey &&
    (allowCommand || !event.metaKey) &&
    !event.shiftKey &&
    target instanceof Node &&
    Boolean(panel?.contains(target)) &&
    !(
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        target.closest('input, textarea, select, [role="textbox"]'))
    ) &&
    !document.querySelector('[role="dialog"][aria-modal="true"]')
  )
}
