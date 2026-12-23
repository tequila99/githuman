import type {
  NotesMoveBody,
  NotesMoveResult,
  NotesDeleteItemsBody,
  NotesDeleteItemsResult
} from '../../shared/notes/types.ts'
import type {
  ImportExternalAsset,
  ExternalAssetResult,
  ExternalAssetInspection,
  NotesWriterLock,
  DeleteNoteFolderResult
} from '../../shared/notes/types.ts'
import { apiGet, apiPatch, apiPost, apiPostForm, apiPostBlob } from './client'
import { notesWriterRecovery } from '@/utils/notes/writer-lock-recovery'
import { MAX_NOTE_ASSET_BYTES } from '../../shared/notes/constants.ts'
import type {
  Note,
  NoteAsset,
  NotesIndex,
  NoteDescriptor,
  NoteMutation,
  NoteResolution,
  NoteRecord
} from '../../shared/notes/types.ts'
function withRecovery<T>(action: () => Promise<T>, interactive = true) {
  return notesWriterRecovery.run(
    action,
    () => apiGet<NotesWriterLock>('/api/notes/writer-lock'),
    lock =>
      apiPost<void>('/api/notes/writer-lock/recover', {
        version: lock.version,
        confirmed: true
      }),
    interactive
  )
}
function notesGet<T>(...args: Parameters<typeof apiGet>) {
  return withRecovery(() => apiGet<T>(...args), false)
}
function notesPost<T>(...args: Parameters<typeof apiPost>) {
  return withRecovery(() => apiPost<T>(...args))
}
function notesPostForm<T>(...args: Parameters<typeof apiPostForm>) {
  return withRecovery(() => apiPostForm<T>(...args))
}
function notesPostBlob(...args: Parameters<typeof apiPostBlob>) {
  return withRecovery(() => apiPostBlob(...args))
}
export const notesApi = {
  moveItems: (body: NotesMoveBody) =>
    notesPost<NotesMoveResult>('/api/notes/items/move', body),
  deleteItems: (body: NotesDeleteItemsBody) =>
    notesPost<NotesDeleteItemsResult>('/api/notes/items/delete', body),
  deleteFolder: (path: string, storageId: string, confirmedRevision?: string) =>
    notesPost<DeleteNoteFolderResult>('/api/notes/folder/delete', {
      path,
      storageId,
      confirmedRevision
    }),
  inspectExternalAsset: (url: string, signal?: AbortSignal) =>
    notesPost<ExternalAssetInspection>(
      '/api/notes/assets/inspect',
      { url },
      signal
    ),
  importExternalAsset: (body: ImportExternalAsset, signal?: AbortSignal) =>
    notesPost<ExternalAssetResult>('/api/notes/assets/import', body, signal),
  previewExternalAsset: (url: string, signal?: AbortSignal) =>
    notesPostBlob('/api/notes/assets/preview', { url }, signal),
  delete: (id: string, storageId: string) =>
    notesPost<void>('/api/notes/delete', { id, storageId }),
  uploadAsset: async (file: File) => {
    if (file.size > MAX_NOTE_ASSET_BYTES) {
      throw new Error('Image must be under 10 MB')
    }
    const body = new FormData()
    body.append('file', file)
    return notesPostForm<NoteAsset>('/api/notes/assets', body)
  },
  resolvePath: (path: string) =>
    notesGet<NoteRecord>('/api/notes/path?path=' + encodeURIComponent(path)),
  index: () => notesGet<NotesIndex>('/api/notes'),
  read: (path: string) =>
    notesGet<Note>('/api/notes/document?path=' + encodeURIComponent(path)),
  create: (path: string, text: string) =>
    notesPost<Note>('/api/notes/document', { path, text }),
  save: (
    path: string,
    text: string,
    version: string,
    id?: string,
    storageId?: string,
    interactive = true
  ) =>
    withRecovery(
      () =>
        apiPatch<Note>('/api/notes/document', {
          path,
          text,
          version,
          id,
          storageId
        }),
      interactive
    ),
  readId: (id: string, storageId: string) =>
    notesGet<Note>(
      '/api/notes/by-id?id=' +
        encodeURIComponent(id) +
        '&storageId=' +
        encodeURIComponent(storageId)
    ),
  descriptor: (id: string, storageId: string) =>
    notesGet<NoteDescriptor>(
      '/api/notes/identity?id=' +
        encodeURIComponent(id) +
        '&storageId=' +
        encodeURIComponent(storageId)
    ),
  resolve: (
    sourceId: string,
    storageId: string,
    text: string,
    href: string,
    occurrence?: number
  ) =>
    notesPost<NoteResolution>('/api/notes/resolve', {
      sourceId,
      storageId,
      text,
      href,
      occurrence
    }),
  resolveIdentity: (issueId: string, restore: boolean, candidateId?: string) =>
    notesPost<void>('/api/notes/identity/resolve', {
      issueId,
      restore,
      candidateId
    }),
  repair: () => notesPost<void>('/api/notes/repair', {}),
  rename: (
    path: string,
    name: string,
    folder: boolean,
    target?: string,
    id?: string,
    revision?: string,
    existingParent = false
  ) =>
    notesPost<NoteMutation>('/api/notes/rename', {
      path,
      name,
      folder,
      target,
      id,
      revision,
      existingParent
    }),
  folder: (path: string) => notesPost<void>('/api/notes/folder', { path })
}
