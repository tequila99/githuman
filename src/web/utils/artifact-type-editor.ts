import { computed, reactive } from 'vue'
import {
  ARTIFACT_TYPE_LABEL_MAX_LENGTH,
  DEFAULT_ARTIFACT_TYPE_ID
} from '../../shared/artifacts/constants.ts'
import { isValidArtifactTypeId } from '../../shared/utils/is-valid-artifact-type-id.ts'
import { ApiRequestError } from '@/api/client'
import type { ArtifactType, ArtifactTypeInput } from '@/api/types'
import { errorMessage } from '@/utils/error-message'
import { requestAttempt, type RequestAttempt } from '@/utils/request-attempt'

// One server code covers a duplicate ID, a version change, a busy database
// and a request ID collision, so the status alone cannot name the cause.
const CONFLICT_STATUS = 409
const NOT_FOUND_STATUS = 404

export type ArtifactTypeEditorMode = 'create' | 'edit'
export type ArtifactTypeEditorFailure =
  | 'invalid'
  | 'network'
  | 'idTaken'
  | 'versionConflict'
  | 'foreign'
  | 'other'
// The field that blocks a save, or null when the input can be sent.
export type ArtifactTypeEditorIssue = 'id' | 'label' | 'generic' | null

export interface ArtifactTypeEditorApi {
  type: (id: string) => Promise<ArtifactType>
  createType: (
    id: string,
    input: ArtifactTypeInput,
    requestId: string
  ) => Promise<ArtifactType>
  updateType: (
    id: string,
    expectedVersion: number,
    input: ArtifactTypeInput,
    requestId: string
  ) => Promise<ArtifactType>
}

interface SentPayload {
  mode: ArtifactTypeEditorMode
  id: string
  expectedVersion: number
  input: ArtifactTypeInput
}

// Tells whether a stored type is the result of the payload that was sent.
function matches(item: ArtifactType, payload: SentPayload) {
  return (
    item.id === payload.id &&
    item.label === payload.input.label &&
    item.active === payload.input.active &&
    (payload.mode === 'create' || item.version > payload.expectedVersion)
  )
}

/**
 * Edits one artifact type at a time and saves it with a version check.
 * A rejected save keeps the input, so no typed text is lost.
 */
export function createArtifactTypeEditor(options: {
  storeId: string
  api: ArtifactTypeEditorApi
  // Runs after the editor state holds the saved type.
  saved: (item: ArtifactType) => void
}) {
  const { storeId, api } = options
  const state = reactive({
    mode: 'create',
    id: '',
    input: { label: '', active: true },
    base: null as ArtifactType | null,
    busy: false,
    error: null as string | null,
    failure: null as ArtifactTypeEditorFailure | null,
    staleRemote: false,
    // True after a lost response: the server may have applied the last save.
    unknownOutcome: false
  })
  let attempt: RequestAttempt | null = null
  let sent: SentPayload | null = null
  let saving: Promise<void> | null = null
  // Changes when another type replaces the form, so late answers are dropped.
  let session = 0

  const issue = computed<ArtifactTypeEditorIssue>(() => {
    if (state.mode === 'create' && !isValidArtifactTypeId(state.id)) {
      return 'id'
    }
    const label = state.input.label.trim()
    if (!label || label.length > ARTIFACT_TYPE_LABEL_MAX_LENGTH) {
      return 'label'
    }
    if (state.id === DEFAULT_ARTIFACT_TYPE_ID && !state.input.active) {
      return 'generic'
    }
    return null
  })
  const dirty = computed(() => {
    if (state.mode === 'edit') {
      return (
        state.input.label !== state.base?.label ||
        state.input.active !== state.base?.active
      )
    }
    return Boolean(state.id || state.input.label || !state.input.active)
  })
  // The user must reload before saving again, or the next save fails the same way.
  const saveBlocked = computed(
    () => state.busy || state.failure === 'versionConflict'
  )
  const canClose = computed(() => !state.busy)

  function resetOutcome() {
    attempt = null
    sent = null
    state.error = null
    state.failure = null
    state.staleRemote = false
    state.unknownOutcome = false
  }

  // Makes the stored type the base of the next save and keeps the input.
  function setBase(item: ArtifactType) {
    state.mode = 'edit'
    state.id = item.id
    state.base = item
  }
  function adopt(item: ArtifactType) {
    setBase(item)
    state.input = { label: item.label, active: item.active }
  }

  function startCreate() {
    session++
    saving = null
    resetOutcome()
    state.busy = false
    state.mode = 'create'
    state.id = ''
    state.base = null
    state.input = { label: '', active: true }
  }

  function startEdit(item: ArtifactType) {
    session++
    saving = null
    resetOutcome()
    state.busy = false
    adopt(item)
  }

  /** Changes the form fields. The ID changes only while a new type is typed. */
  function edit(patch: {
    id?: string
    label?: string
    active?: boolean
  }): void {
    if (state.busy || state.failure === 'versionConflict') return
    if (patch.id !== undefined && state.mode === 'create') {
      state.id = patch.id
    }
    if (patch.label !== undefined) state.input.label = patch.label
    if (patch.active !== undefined) state.input.active = patch.active
    state.error = null
    state.failure = null
  }

  function currentInput(): ArtifactTypeInput {
    return { label: state.input.label.trim(), active: state.input.active }
  }

  function finish(item: ArtifactType) {
    resetOutcome()
    adopt(item)
    options.saved(item)
  }

  // A lost response may hide a committed save: compare the stored record first.
  async function resolveUnknownOutcome(): Promise<ArtifactType | null> {
    const previous = sent
    if (!state.unknownOutcome || !previous) return null
    try {
      const record = await api.type(previous.id)
      if (record.storeId === storeId && matches(record, previous)) {
        return record
      }
      state.unknownOutcome = false
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === NOT_FOUND_STATUS) {
        state.unknownOutcome = false
        return null
      }
      throw err
    }
    return null
  }

  async function classifyConflict(
    err: ApiRequestError,
    payload: SentPayload
  ): Promise<void> {
    state.error = errorMessage(err)
    state.failure = 'other'
    let record: ArtifactType
    try {
      record = await api.type(payload.id)
    } catch {
      // Not readable: show the server text and let the user retry.
      return
    }
    if (record.storeId !== storeId || record.id !== payload.id) return
    if (payload.mode === 'create') {
      state.failure = 'idTaken'
    } else if (record.version > payload.expectedVersion) {
      state.failure = 'versionConflict'
    }
  }

  async function run(): Promise<void> {
    const mine = session
    if (issue.value) {
      state.failure = 'invalid'
      state.error = null
      return
    }
    state.busy = true
    state.error = null
    state.failure = null
    try {
      if (state.unknownOutcome) {
        let adopted: ArtifactType | null = null
        try {
          adopted = await resolveUnknownOutcome()
        } catch (err) {
          if (mine !== session) return
          state.failure = err instanceof ApiRequestError ? 'other' : 'network'
          state.error = errorMessage(err)
          return
        }
        if (mine !== session) return
        if (adopted && adopted.id !== state.id) {
          // The user typed another ID, so the new input is a new type.
          // Report the earlier record and send a create for the new ID.
          resetOutcome()
          options.saved(adopted)
        } else if (adopted) {
          const input = currentInput()
          if (
            input.label === adopted.label &&
            input.active === adopted.active
          ) {
            finish(adopted)
            return
          }
          // The earlier save worked, and the user typed more since then.
          // Keep the new input and send it as an update of the stored record.
          setBase(adopted)
          attempt = null
          sent = null
          state.unknownOutcome = false
          options.saved(adopted)
        }
      }
      const payload: SentPayload = {
        // An edit always has a base; a new type has none.
        mode: state.base ? 'edit' : 'create',
        id: state.id,
        expectedVersion: state.base?.version ?? 0,
        input: currentInput()
      }
      attempt = requestAttempt(attempt, payload)
      sent = payload
      let result: ArtifactType
      try {
        result =
          payload.mode === 'create'
            ? await api.createType(payload.id, payload.input, attempt.requestId)
            : await api.updateType(
                payload.id,
                payload.expectedVersion,
                payload.input,
                attempt.requestId
              )
      } catch (err) {
        if (mine !== session) return
        if (err instanceof ApiRequestError) {
          if (err.status === CONFLICT_STATUS) {
            await classifyConflict(err, payload)
          } else {
            state.failure = 'other'
            state.error = errorMessage(err)
          }
        } else {
          state.failure = 'network'
          state.unknownOutcome = true
          state.error = errorMessage(err)
        }
        return
      }
      if (mine !== session) return
      if (result.storeId !== storeId || result.id !== payload.id) {
        state.failure = 'foreign'
        state.error = null
        return
      }
      // An old replay must not roll the form back to an older version.
      if (state.base && result.version < state.base.version) {
        resetOutcome()
        return
      }
      finish(result)
    } finally {
      if (mine === session) state.busy = false
    }
  }

  /** Sends the input. A second call during a save returns the same Promise. */
  function save(): Promise<void> {
    if (saving) return saving
    if (state.failure === 'versionConflict') return Promise.resolve()
    const running = run().finally(() => {
      if (saving === running) saving = null
    })
    saving = running
    return running
  }

  /** Replaces the input with the stored type. This drops the local changes. */
  async function reload(): Promise<void> {
    if (state.busy || state.mode !== 'edit') return
    const mine = session
    const id = state.id
    state.busy = true
    try {
      const record = await api.type(id)
      if (mine !== session) return
      if (record.storeId !== storeId || record.id !== id) {
        state.failure = 'foreign'
        state.error = null
        return
      }
      resetOutcome()
      adopt(record)
      options.saved(record)
    } catch (err) {
      if (mine !== session) return
      state.failure = 'other'
      state.error = errorMessage(err)
    } finally {
      if (mine === session) state.busy = false
    }
  }

  /** Takes a type that arrived from the list or from a server event. */
  function applyRemote(item: ArtifactType): void {
    if (
      state.mode !== 'edit' ||
      item.storeId !== storeId ||
      item.id !== state.id ||
      !state.base ||
      item.version <= state.base.version
    ) {
      return
    }
    if (dirty.value || state.busy) {
      // The server answers 409 if the user saves over the newer version.
      state.staleRemote = true
      return
    }
    adopt(item)
    state.staleRemote = false
  }

  return {
    state,
    issue,
    dirty,
    saveBlocked,
    canClose,
    startCreate,
    startEdit,
    edit,
    save,
    reload,
    applyRemote
  }
}

export type ArtifactTypeEditor = ReturnType<typeof createArtifactTypeEditor>
