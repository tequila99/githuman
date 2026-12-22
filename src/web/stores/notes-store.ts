import type { NotesBatchItem } from '../../shared/notes/types.ts'
import { noteChildPath, noteParentPath } from '../../shared/notes/note-path.ts'
import { computed, reactive, ref } from 'vue'
import { defineStore } from 'pinia'
import { notesApi } from '@/api/notes'
import { ApiRequestError } from '@/api/client'
import { errorMessage } from '@/utils/error-message'
import { reconcileNoteEntries } from '@/utils/notes/reconcile-entries'
import { singleFlight } from '@/utils/single-flight'
import { noteMetadata } from '../../shared/notes/document.ts'
import type {
  Note,
  NotesIndex,
  NoteDescriptor
} from '../../shared/notes/types.ts'

export interface NoteDraft {
  id?: string
  storageId?: string
  path: string
  text: string
  saved: string
  version: string
  status: 'saved' | 'dirty' | 'saving' | 'error' | 'conflict'
  error: string
  disk: Note | null
  revision: number
  deleted?: boolean
  /** The user left the note without a save; navigation does not wait for this draft. */
  kept?: boolean
}

function readDraft(draft: NoteDraft) {
  return draft.id && draft.storageId
    ? notesApi.readId(draft.id, draft.storageId)
    : notesApi.read(draft.path)
}

export const useNotesStore = defineStore('notes', () => {
  const index = ref<NotesIndex>({ entries: [], storage: '', warning: null })
  const selectedId = ref('')
  const createdId = ref('')
  const descriptor = ref<NoteDescriptor | null>(null)
  const drafts = reactive<Record<string, NoteDraft>>({})
  const error = ref('')
  const loading = ref(false)
  const current = computed(() => drafts[selectedId.value])
  const selected = computed(
    () => current.value?.path ?? descriptor.value?.note.path ?? ''
  )
  const pending = new Map<string, Promise<boolean>>()
  let selection = 0

  function install(note: Note) {
    const id = note.id ?? note.path
    const previous = drafts[id]
    drafts[id] = {
      ...note,
      saved: note.text,
      status: 'saved',
      error: '',
      disk: null,
      revision: (previous?.revision ?? 0) + 1
    }
  }
  // Reopening a note keeps its unsaved draft; a newer disk version becomes a conflict.
  function adopt(note: Note) {
    const previous = drafts[note.id ?? note.path]
    if (!previous || previous.text === previous.saved) {
      install(note)
      return
    }
    // An external rename keeps the version, because the version is a text hash.
    previous.path = note.path
    if (note.version !== previous.version) {
      previous.status = 'conflict'
      previous.disk = note
      previous.error = 'The note changed on disk.'
    }
  }
  function draftKey(path: string) {
    return drafts[path]
      ? path
      : (Object.keys(drafts).find(id => drafts[id]?.path === path) ?? path)
  }
  function edit(path: string, text: string) {
    const draft = drafts[draftKey(path)]
    if (!draft || draft.text === text) return
    draft.text = text
    draft.kept = false
    if (draft.status !== 'conflict') {
      draft.status = text === draft.saved ? 'saved' : 'dirty'
      draft.error = ''
    }
  }
  async function write(path: string, interactive: boolean): Promise<boolean> {
    const draft = drafts[path]
    if (!draft || draft.deleted) return true
    while (draft.text !== draft.saved) {
      if (draft.status === 'conflict') return false
      const metadata = noteMetadata(draft.text)
      if (metadata.error) {
        draft.status = 'error'
        draft.error = metadata.error
        return false
      }
      const text = draft.text
      draft.status = 'saving'
      try {
        const saved = await notesApi.save(
          draft.path,
          text,
          draft.version,
          draft.id,
          draft.storageId,
          interactive
        )
        draft.path = saved.path
        draft.saved = saved.text
        draft.version = saved.version
        draft.error = ''
      } catch (err) {
        draft.status =
          err instanceof ApiRequestError && err.status === 409
            ? 'conflict'
            : 'error'
        draft.error = errorMessage(err)
        if (draft.status === 'conflict') {
          draft.disk = await readDraft(draft).catch(() => null)
        }
        return false
      }
    }
    draft.status = 'saved'
    draft.kept = false
    return true
  }
  // Background saves do not reopen a cancelled writer lock confirmation.
  async function save(
    path = selectedId.value,
    interactive = true
  ): Promise<boolean> {
    path = draftKey(path)
    const existing = pending.get(path)
    if (existing) {
      const ok = await existing
      return ok ? save(path, interactive) : false
    }
    const promise = write(path, interactive)
    pending.set(path, promise)
    try {
      return await promise
    } finally {
      pending.delete(path)
    }
  }
  /**
   * Navigation saves the draft first. A draft that the user chose to keep
   * does not block navigation, and its unchanged text is not sent again.
   */
  async function settle(
    path = selectedId.value,
    interactive = true
  ): Promise<boolean> {
    if (drafts[draftKey(path)]?.kept) return true
    return save(path, interactive)
  }
  function keep(path = selectedId.value) {
    const draft = drafts[draftKey(path)]
    if (draft && draft.text !== draft.saved) draft.kept = true
  }
  // The editor reloads its text when the revision changes.
  function discard(path = selectedId.value) {
    const key = draftKey(path)
    const draft = drafts[key]
    if (!draft) return
    // A conflict discards to the disk version, so the next edit does not get 409.
    if (draft.status === 'conflict' && draft.disk) {
      install(draft.disk)
      return
    }
    drafts[key] = {
      ...draft,
      text: draft.saved,
      status: 'saved',
      error: '',
      disk: null,
      kept: false,
      revision: draft.revision + 1
    }
  }
  const refresh = singleFlight(async () => {
    try {
      const next = await notesApi.index()
      const entries = reconcileNoteEntries(index.value.entries, next.entries)
      if (
        entries !== index.value.entries ||
        next.storage !== index.value.storage ||
        next.warning !== index.value.warning ||
        next.storageId !== index.value.storageId ||
        next.revision !== index.value.revision ||
        JSON.stringify(next.issues) !== JSON.stringify(index.value.issues)
      ) {
        index.value = { ...next, entries }
      }
      const path = selectedId.value
      if (pending.has(path)) await pending.get(path)
      const draft = drafts[path]
      if (draft) {
        try {
          const requestedVersion = draft.version
          const disk = await readDraft(draft)
          if (
            selectedId.value !== path ||
            drafts[path] !== draft ||
            draft.version !== requestedVersion
          ) {
            return
          }
          draft.path = disk.path
          if (disk.id && disk.id !== draft.id && draft.text === draft.saved) {
            install(disk)
            selectedId.value = disk.id
            delete drafts[path]
            return
          }
          if (disk.version !== draft.version) {
            if (draft.text === draft.saved) {
              install(disk)
            } else {
              draft.status = 'conflict'
              draft.disk = disk
              draft.error = 'The note changed on disk.'
            }
          }
        } catch (err) {
          draft.status =
            err instanceof ApiRequestError && err.status === 404
              ? 'conflict'
              : 'error'
          draft.disk = null
          draft.error = errorMessage(err)
        }
      }
      if (descriptor.value && index.value.storageId) {
        descriptor.value = await notesApi.descriptor(
          descriptor.value.note.id,
          index.value.storageId
        )
        const selectedDraft = drafts[descriptor.value.note.id]
        if (descriptor.value.note.presence === 'deleted' && selectedDraft) {
          selectedDraft.deleted = true
        }
      }
      error.value = ''
    } catch (err) {
      error.value = errorMessage(err)
    }
  })
  async function select(path: string): Promise<boolean> {
    const request = ++selection
    if (!(await settle())) return false
    loading.value = true
    try {
      const note = await notesApi.read(path)
      if (request !== selection) return false
      adopt(note)
      selectedId.value = note.id ?? note.path
      descriptor.value = null
      error.value = ''
      return true
    } catch (err) {
      error.value = errorMessage(err)
      return false
    } finally {
      if (request === selection) loading.value = false
    }
  }
  async function create(path: string, text = '') {
    if (!(await settle())) return false
    try {
      const note = await notesApi.create(path, text)
      install(note)
      createdId.value = note.id ?? note.path
      await refresh()
      return true
    } catch (err) {
      error.value = errorMessage(err)
      return false
    }
  }
  async function rename(
    path: string,
    name: string,
    isFolder: boolean,
    destination?: string,
    expectedId?: string,
    existingParent = false
  ): Promise<boolean> {
    const affected = (value: string) =>
      value === path || (isFolder && value.startsWith(path + '/'))
    for (const key of Object.keys(drafts)) {
      // A kept draft of another note does not block this rename.
      const draft = drafts[key]
      if (draft?.kept && !affected(draft.path)) continue
      if (!(await save(key))) {
        error.value = drafts[key]?.error || 'Save the note before renaming.'
        return false
      }
    }
    try {
      await refresh()
      const noteId = index.value.entries.find(
        entry => entry.path === path && !entry.folder
      )?.id
      if (expectedId && noteId !== expectedId) {
        throw new Error('The note moved or changed. Try again.')
      }
      await notesApi.rename(
        path,
        name,
        isFolder,
        destination,
        noteId,
        index.value.revision,
        existingParent
      )
      const target = destination ?? noteChildPath(noteParentPath(path), name)
      const remap = (value: string) => target + value.slice(path.length)
      for (const key of Object.keys(drafts)) {
        if (!affected(drafts[key]!.path)) continue
        const draft = drafts[key]!
        const oldPath = draft.path
        draft.path = remap(oldPath)
        if (!draft.id) {
          delete drafts[key]
          drafts[draft.path] = draft
          if (selectedId.value === key) selectedId.value = draft.path
        }
      }

      await refresh()
      return true
    } catch (err) {
      error.value = errorMessage(err)
      return false
    }
  }
  async function saveGroup(items: NotesBatchItem[], all: boolean) {
    for (const key of Object.keys(drafts)) {
      const draft = drafts[key]!
      const affected = items.some(
        item =>
          draft.path === item.path ||
          (item.folder && draft.path.startsWith(item.path + '/'))
      )
      if (!affected && (!all || draft.kept)) continue
      if (!(await save(key))) {
        error.value = draft.error || 'Save the note before this operation.'
        return false
      }
    }
    return true
  }
  async function moveItems(
    items: NotesBatchItem[],
    target: string
  ): Promise<boolean> {
    if (!(await saveGroup(items, true))) return false
    try {
      await refresh()
      const storageId = index.value.storageId
      if (!storageId) throw new Error('Notes storage is unavailable.')
      const result = await notesApi.moveItems({
        storageId,
        items,
        target,
        ...(index.value.revision ? { revision: index.value.revision } : {})
      })
      if (result.status === 'conflict') {
        throw new Error(
          result.conflicts
            ?.map(item => item.path + ': ' + item.reason)
            .join(', ') || 'The entries changed. Try again.'
        )
      }
      for (const draft of Object.values(drafts)) {
        const item = items.find(
          candidate =>
            draft.path === candidate.path ||
            (candidate.folder && draft.path.startsWith(candidate.path + '/'))
        )
        if (item) {
          draft.path =
            noteChildPath(target, item.path.split('/').at(-1)!) +
            draft.path.slice(item.path.length)
        }
      }
      await refresh()
      return true
    } catch (err) {
      error.value = errorMessage(err)
      await refresh()
      error.value = errorMessage(err)
      return false
    }
  }
  async function removeItems(
    items: NotesBatchItem[],
    confirmedRevision?: string
  ) {
    if (!(await saveGroup(items, false))) return null
    try {
      const storageId = index.value.storageId
      if (!storageId) throw new Error('Notes storage is unavailable.')
      const result = await notesApi.deleteItems({
        storageId,
        items,
        ...(confirmedRevision ? { confirmedRevision } : {})
      })
      if (result.status === 'conflict') {
        throw new Error(
          result.conflicts
            ?.map(item => item.path + ': ' + item.reason)
            .join(', ') || 'The entries changed. Try again.'
        )
      }
      if (result.status === 'deleted') {
        for (const key of Object.keys(drafts)) {
          const draft = drafts[key]!
          if (
            !items.some(
              item =>
                draft.path === item.path ||
                (item.folder && draft.path.startsWith(item.path + '/'))
            )
          ) {
            continue
          }
          delete drafts[key]
          if (selectedId.value === key) clearSelection()
        }
        await refresh()
      }
      return result
    } catch (err) {
      error.value = errorMessage(err)
      return null
    }
  }
  async function remove(
    path: string,
    expectedId?: string,
    expectedStorageId?: string
  ): Promise<boolean> {
    const entry = index.value.entries.find(
      note => note.path === path && !note.folder
    )
    const storageId = index.value.storageId
    if (
      !entry?.id ||
      !storageId ||
      (expectedId !== undefined && expectedId !== entry.id) ||
      (expectedStorageId !== undefined && expectedStorageId !== storageId)
    ) {
      error.value = 'The note is no longer available.'
      return false
    }
    if (!(await save(path))) {
      error.value =
        drafts[draftKey(path)]?.error || 'Save the note before deleting.'
      return false
    }
    try {
      await notesApi.delete(entry.id, storageId)
      delete drafts[entry.id]
      delete drafts[path]
      if (selectedId.value === entry.id || selectedId.value === path) {
        clearSelection()
      }
      await refresh()
      return true
    } catch (err) {
      error.value = errorMessage(err)
      return false
    }
  }
  async function removeFolder(path: string, confirmedRevision?: string) {
    const storageId = index.value.storageId
    if (!path || !storageId) {
      error.value = 'The folder is no longer available.'
      return null
    }
    const affected = (value: string) => value.startsWith(path + '/')
    // Save drafts before the request, so the server revision includes them.
    // A later save changes the revision and repeats the confirmation.
    // Autosave writes these drafts soon anyway, so a cancel does not add a new write.
    for (const key of Object.keys(drafts)) {
      if (affected(drafts[key]!.path) && !(await save(key))) {
        error.value = drafts[key]?.error || 'Save the note before deleting.'
        return null
      }
    }
    try {
      const result = await notesApi.deleteFolder(
        path,
        storageId,
        confirmedRevision
      )
      if (result.status !== 'deleted') {
        return { ...result, removedSelection: false }
      }
      const selectedRemoved = affected(selected.value)
      for (const key of Object.keys(drafts)) {
        if (affected(drafts[key]!.path)) delete drafts[key]
      }
      if (selectedRemoved) clearSelection()
      await refresh()
      return { ...result, removedSelection: selectedRemoved }
    } catch (err) {
      error.value = errorMessage(err)
      return null
    }
  }
  async function folder(path: string) {
    try {
      await notesApi.folder(path)
      await refresh()
    } catch (err) {
      error.value = errorMessage(err)
    }
  }
  async function reloadDisk() {
    const path = selectedId.value
    await pending.get(path)
    try {
      const draft = drafts[path]
      if (!draft) return false
      install(await readDraft(draft))
      return true
    } catch (err) {
      error.value = errorMessage(err)
      return false
    }
  }
  async function saveCopy(path: string) {
    const draft = current.value
    if (!draft) return false
    try {
      const note = await notesApi.create(path, draft.text)
      install(note)
      createdId.value = note.id ?? note.path
      delete drafts[draft.id ?? draft.path]
      await refresh()
      return true
    } catch (err) {
      error.value = errorMessage(err)
      return false
    }
  }
  async function selectId(id: string, storageId: string): Promise<boolean> {
    const request = ++selection
    if (!(await settle())) return false
    loading.value = true
    try {
      const info = await notesApi.descriptor(id, storageId)
      const note =
        info.note.presence === 'present'
          ? await notesApi.readId(info.note.id, storageId)
          : null
      if (request !== selection) return false
      descriptor.value = info
      selectedId.value = info.note.id
      if (note) adopt(note)
      error.value = ''
      return true
    } catch (err) {
      if (request === selection) {
        selectedId.value = ''
        descriptor.value = null
        error.value = errorMessage(err)
      }
      return false
    } finally {
      if (request === selection) loading.value = false
    }
  }
  function clearSelection() {
    selectedId.value = ''
    descriptor.value = null
  }
  async function resolveIdentity(
    issueId: string,
    restore: boolean,
    candidateId?: string
  ) {
    if (!(await settle())) return false
    try {
      await notesApi.resolveIdentity(issueId, restore, candidateId)
      await refresh()
      return true
    } catch (err) {
      error.value = errorMessage(err)
      return false
    }
  }
  async function repair() {
    if (!(await settle())) return
    try {
      await notesApi.repair()
      await refresh()
    } catch (err) {
      error.value = errorMessage(err)
    }
  }
  return {
    createdId,
    selectedId,
    descriptor,
    selectId,
    clearSelection,
    resolveIdentity,
    repair,
    index,
    selected,
    drafts,
    current,
    error,
    loading,
    edit,
    save,
    settle,
    keep,
    discard,
    refresh,
    select,
    create,
    folder,
    reloadDisk,
    saveCopy,
    remove,
    removeFolder,
    moveItems,
    removeItems,
    rename
  }
})
