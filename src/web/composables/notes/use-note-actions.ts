import { inject, provide, type InjectionKey } from 'vue'

export interface NoteActions {
  rename(path: string, folder: boolean, move?: boolean): void
  remove(path: string, folder: boolean): void
}

// The page owns one workflow for menu and keyboard actions.
const NOTE_ACTIONS: InjectionKey<NoteActions> = Symbol('note-actions')

export function provideNoteActions(actions: NoteActions) {
  provide(NOTE_ACTIONS, actions)
}

export function useNoteActions(): NoteActions {
  const actions = inject(NOTE_ACTIONS)
  if (!actions) throw new Error('Note actions require a page provider.')
  return actions
}
