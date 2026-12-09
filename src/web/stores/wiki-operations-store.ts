import {
  isActiveLibrarian,
  isTerminalOperationState
} from '../../shared/wiki/operation-state'
import { computed, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { wikiOperationsApi } from '@/api/wiki-operations'
import type { AgentStartChoice, WikiOperation } from '@/api/types'
import { errorMessage } from '@/utils/error-message'
import { singleFlight } from '@/utils/single-flight'

export interface IngestNote {
  storageId: string
  noteId: string
  path: string
}

/** Dialog of an operation: the note ingest form or the question form. */
export type WikiDialogKind = 'ingest' | 'query'

/** A query and the save of its answer share the question dialog. */
function dialogOf(operation: WikiOperation): WikiDialogKind {
  return operation.kind === 'query' || operation.kind === 'save_answer'
    ? 'query'
    : 'ingest'
}

/**
 * Every librarian operation and the one dialog that shows them (ADR 0154, 0157).
 * The dialog only shows an operation: closing it never cancels the work.
 */
export const useWikiOperationsStore = defineStore('wiki-operations', () => {
  const operations = shallowRef<WikiOperation[]>([])
  const selectedId = ref<string | null>(null)
  const operation = computed(
    () => operations.value.find(item => item.id === selectedId.value) ?? null
  )
  const activeOperations = computed(() =>
    operations.value.filter(isActiveLibrarian)
  )
  const loaded = ref(false)
  const ownCancellations = new Set<string>()
  // Operations that this tab started: their next step opens a dialog here.
  const ownStarts = new Set<string>()
  let selectionVersion = 0
  let requestVersion = 0
  const versions = new Map<string, number>()
  const note = shallowRef<IngestNote | null>(null)
  const startKind = ref<WikiDialogKind>('ingest')
  const dialog = ref(false)
  const dialogKind = computed<WikiDialogKind>(() =>
    operation.value ? dialogOf(operation.value) : startKind.value
  )
  const error = ref<string | null>(null)
  const transcript = shallowRef<{ at: string; kind: string; text: string }[]>(
    []
  )

  const load = singleFlight(async () => {
    const version = ++requestVersion
    try {
      const result = await wikiOperationsApi.list()
      const current = new Map(operations.value.map(item => [item.id, item]))
      const incoming = new Set(result.operations.map(item => item.id))
      operations.value = [
        ...result.operations.map(next => {
          const existing = current.get(next.id)
          if (existing && !accepts(next, existing, version)) return existing
          versions.set(next.id, version)
          return next
        }),
        ...operations.value.filter(
          item =>
            !incoming.has(item.id) && (versions.get(item.id) ?? 0) > version
        )
      ]
      loaded.value = true
    } catch (cause) {
      error.value = errorMessage(cause)
    }
  })

  function show(kind: WikiDialogKind, id: string | null) {
    startKind.value = kind
    selectedId.value = id
    selectionVersion++
    transcript.value = []
    error.value = null
    dialog.value = true
  }

  /** Opens the ingest form for a note. */
  function open(next: IngestNote) {
    note.value = next
    show('ingest', null)
  }

  /** Opens the question form. */
  function openQuery() {
    note.value = null
    show('query', null)
  }

  function hide() {
    dialog.value = false
  }

  function accepts(
    next: WikiOperation,
    current: WikiOperation,
    version: number
  ) {
    return (
      (versions.get(next.id) ?? 0) <= version &&
      !(
        isTerminalOperationState(current.state) &&
        !isTerminalOperationState(next.state)
      )
    )
  }

  function upsert(next: WikiOperation, version = ++requestVersion) {
    const current = operations.value.find(item => item.id === next.id)
    if (current && !accepts(next, current, version)) return
    versions.set(next.id, version)
    operations.value = current
      ? operations.value.map(item => (item.id === next.id ? next : item))
      : [next, ...operations.value]
  }

  async function openOperation(id: string) {
    const known = operations.value.find(item => item.id === id)
    note.value = null
    show(known ? dialogOf(known) : startKind.value, id)
    await loadOperation(id)
  }

  async function loadOperation(id: string) {
    const version = selectionVersion
    const request = ++requestVersion
    try {
      const next = await wikiOperationsApi.get(id)
      upsert(next, request)
      const entries = (await wikiOperationsApi.transcript(id)).entries
      if (selectedId.value === id && version === selectionVersion) {
        transcript.value = entries
      }
      return next
    } catch (cause) {
      if (selectedId.value === id && version === selectionVersion) {
        error.value = errorMessage(cause)
      }
      return null
    }
  }

  /**
   * Runs a start request of this tab. The started operation is selected, so a
   * dialog that stays open shows it. The caller shows a returned error.
   */
  async function started(request: () => Promise<WikiOperation>) {
    const selection = selectionVersion
    const version = ++requestVersion
    try {
      const next = await request()
      ownStarts.add(next.id)
      upsert(next, version)
      if (selection === selectionVersion) selectedId.value = next.id
      return next
    } catch (cause) {
      error.value = errorMessage(cause)
      return null
    }
  }

  function start(input: {
    requestId: string
    wikiIds?: string[]
    auto?: boolean
    launch?: AgentStartChoice
  }) {
    const current = note.value
    if (!current) return Promise.resolve(null)
    return started(() =>
      wikiOperationsApi.start({
        requestId: input.requestId,
        kind: 'ingest',
        note: { storageId: current.storageId, noteId: current.noteId },
        ...(input.wikiIds ? { wikiIds: input.wikiIds } : {}),
        ...(input.auto ? { auto: true } : {}),
        ...(input.launch ? { launch: input.launch } : {})
      })
    )
  }

  function ask(question: string, wikiIds: string[]) {
    return started(() =>
      wikiOperationsApi.query({
        requestId: crypto.randomUUID(),
        question,
        ...(wikiIds.length ? { wikiIds } : {})
      })
    )
  }

  /** Saves the answer of the selected query. The new operation replaces it in the dialog. */
  function saveAnswer(wikiIds: string[]) {
    const query = operation.value
    if (query?.kind !== 'query') return Promise.resolve(null)
    return started(() =>
      wikiOperationsApi.saveAnswer(query.id, {
        requestId: crypto.randomUUID(),
        wikiIds
      })
    )
  }

  /** Starts a lint. The caller shows the error. A choice opens the dialog. */
  async function startLint(wikiId: string) {
    const request = ++requestVersion
    const next = await wikiOperationsApi.startLint({
      requestId: crypto.randomUUID(),
      wikiId
    })
    ownStarts.add(next.id)
    upsert(next, request)
    if (next.state === 'awaiting_choice') await openOperation(next.id)
    return next
  }

  /** Runs a step of the selected operation; true when the server accepted it. */
  async function step(request: (id: string) => Promise<WikiOperation>) {
    if (!operation.value) return false
    const version = ++requestVersion
    try {
      upsert(await request(operation.value.id), version)
      return true
    } catch (cause) {
      error.value = errorMessage(cause)
      return false
    }
  }

  function confirmTargets(input: {
    wikiIds: string[]
    newWiki?: {
      requestId: string
      name: string
      description?: string
      language: 'en' | 'ru'
    }
  }) {
    return step(id => wikiOperationsApi.targets(id, input))
  }

  function choose(choice: AgentStartChoice | null) {
    return step(id => wikiOperationsApi.choose(id, choice))
  }

  async function cancel(id = selectedId.value) {
    if (!id) return false
    ownCancellations.add(id)
    const request = ++requestVersion
    try {
      upsert(await wikiOperationsApi.cancel(id), request)
      return true
    } catch (cause) {
      ownCancellations.delete(id)
      error.value = errorMessage(cause)
      return false
    }
  }

  /**
   * Answer to a batch of SSE wiki:operation events: one list read for the batch,
   * then the operation that the dialog shows, if the batch names it.
   */
  async function changed(ids: readonly string[]) {
    await load()
    const id = operation.value?.id
    if (id !== undefined && ids.includes(id)) await loadOperation(id)
  }

  return {
    operations,
    selectedId,
    activeOperations,
    loaded,
    ownCancellations,
    ownStarts,
    operation,
    note,
    dialog,
    dialogKind,
    error,
    transcript,
    load,
    open,
    openQuery,
    hide,
    openOperation,
    loadOperation,
    startLint,
    start,
    ask,
    saveAnswer,
    confirmTargets,
    choose,
    cancel,
    changed
  }
})
