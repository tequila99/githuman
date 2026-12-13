import { noteParentPath } from '../../../shared/notes/note-path.ts'
import type { NoteEntry } from '../../../shared/notes/types.ts'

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

export function noteActionTarget(
  entries: readonly NoteEntry[],
  activeFolder: string | null,
  selected: string
) {
  const path = activeFolder ?? selected
  if (!path) return null
  return (
    entries.find(
      entry =>
        entry.path === path &&
        (activeFolder !== null
          ? entry.folder
          : !entry.folder && entry.presence === 'present')
    ) ?? null
  )
}

export function noteShortcutAllowed(
  event: KeyboardEvent,
  panel: HTMLElement | null
): boolean {
  const target = event.target
  return (
    !event.defaultPrevented &&
    !event.repeat &&
    !event.isComposing &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.metaKey &&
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
