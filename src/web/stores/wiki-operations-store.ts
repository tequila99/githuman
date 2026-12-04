import { ref, shallowRef } from 'vue'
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

/** The note being prepared for ingest and the resulting operation dialog. */
export const useWikiOperationsStore = defineStore('wiki-operations', () => {
  const operations = shallowRef<WikiOperation[]>([])
  const operation = shallowRef<WikiOperation | null>(null)
  const note = shallowRef<IngestNote | null>(null)
  const dialog = ref(false)
  const error = ref<string | null>(null)
  const transcript = shallowRef<{ at: string; kind: string; text: string }[]>(
    []
  )

  const load = singleFlight(async () => {
    try {
      const result = await wikiOperationsApi.list()
      operations.value = result.operations
    } catch (cause) {
      error.value = errorMessage(cause)
    }
  })

  function open(next: IngestNote) {
    note.value = next
    operation.value = null
    transcript.value = []
    error.value = null
    dialog.value = true
  }

  function close() {
    dialog.value = false
    note.value = null
    operation.value = null
    transcript.value = []
    error.value = null
  }

  async function setOperation(next: WikiOperation | null) {
    operation.value = next
    if (next) await load()
  }

  async function loadOperation(id: string) {
    try {
      const next = await wikiOperationsApi.get(id)
      operation.value = next
      transcript.value = (await wikiOperationsApi.transcript(id)).entries
      return next
    } catch (cause) {
      error.value = errorMessage(cause)
      return null
    }
  }

  async function start(input: {
    requestId: string
    wikiIds?: string[]
    auto?: boolean
    launch?: AgentStartChoice
  }) {
    if (!note.value) return
    try {
      const next = await wikiOperationsApi.start({
        requestId: input.requestId,
        kind: 'ingest',
        note: {
          storageId: note.value.storageId,
          noteId: note.value.noteId
        },
        ...(input.wikiIds ? { wikiIds: input.wikiIds } : {}),
        ...(input.auto ? { auto: true } : {}),
        ...(input.launch ? { launch: input.launch } : {})
      })
      await setOperation(next)
    } catch (cause) {
      error.value = errorMessage(cause)
    }
  }

  async function confirmTargets(input: {
    wikiIds: string[]
    newWiki?: {
      requestId: string
      name: string
      description?: string
      language: 'en' | 'ru'
    }
  }) {
    if (!operation.value) return
    try {
      await setOperation(
        await wikiOperationsApi.targets(operation.value.id, input)
      )
    } catch (cause) {
      error.value = errorMessage(cause)
    }
  }

  async function choose(choice: AgentStartChoice | null) {
    if (!operation.value) return
    try {
      await setOperation(
        await wikiOperationsApi.choose(operation.value.id, choice)
      )
    } catch (cause) {
      error.value = errorMessage(cause)
    }
  }

  async function cancel() {
    if (!operation.value) return
    try {
      await setOperation(await wikiOperationsApi.cancel(operation.value.id))
    } catch (cause) {
      error.value = errorMessage(cause)
    }
  }

  /** SSE wiki:operation: refresh the operation that this dialog shows. */
  async function changed(id: string) {
    await load()
    if (operation.value?.id === id) await loadOperation(id)
  }

  return {
    operations,
    operation,
    note,
    dialog,
    error,
    transcript,
    load,
    open,
    close,
    setOperation,
    loadOperation,
    start,
    confirmTargets,
    choose,
    cancel,
    changed
  }
})
