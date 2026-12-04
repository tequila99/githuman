import { computed, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { wikiOperationsApi } from '@/api/wiki-operations'
import type { AgentStartChoice, WikiOperation } from '@/api/types'
import { errorMessage } from '@/utils/error-message'

/** State of the wiki question dialog and its saved-answer operation. */
export const useWikiQueryStore = defineStore('wiki-query', () => {
  const dialog = ref(false)
  const operation = shallowRef<WikiOperation | null>(null)
  const error = ref<string | null>(null)
  const transcript = shallowRef<{ at: string; kind: string; text: string }[]>(
    []
  )
  const saving = ref(false)
  const saved = ref(false)
  const mode = computed(() =>
    operation.value?.kind === 'save_answer' ? 'save' : 'query'
  )

  function open() {
    dialog.value = true
    operation.value = null
    error.value = null
    transcript.value = []
    saved.value = false
  }

  function close() {
    dialog.value = false
    operation.value = null
    error.value = null
    transcript.value = []
    saved.value = false
  }

  async function setOperation(next: WikiOperation | null) {
    operation.value = next
    if (next) await refresh()
  }

  async function refresh() {
    if (!operation.value) return
    try {
      operation.value = await wikiOperationsApi.get(operation.value.id)
      transcript.value = (
        await wikiOperationsApi.transcript(operation.value.id)
      ).entries
    } catch (cause) {
      error.value = errorMessage(cause)
    }
  }

  async function ask(question: string, wikiIds: string[]) {
    try {
      await setOperation(
        await wikiOperationsApi.query({
          requestId: crypto.randomUUID(),
          question,
          ...(wikiIds.length ? { wikiIds } : {})
        })
      )
    } catch (cause) {
      error.value = errorMessage(cause)
    }
  }

  async function choose(choice: AgentStartChoice | null) {
    if (!operation.value) return
    try {
      const next = await wikiOperationsApi.choose(operation.value.id, choice)
      await setOperation(next)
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

  async function save(wikiIds: string[]) {
    if (!operation.value || operation.value.kind !== 'query') return
    saving.value = true
    try {
      const next = await wikiOperationsApi.saveAnswer(operation.value.id, {
        requestId: crypto.randomUUID(),
        wikiIds
      })
      saved.value = true
      await setOperation(next)
    } catch (cause) {
      error.value = errorMessage(cause)
    } finally {
      saving.value = false
    }
  }

  return {
    dialog,
    operation,
    error,
    transcript,
    saving,
    saved,
    mode,
    open,
    close,
    refresh,
    setOperation,
    ask,
    choose,
    cancel,
    save
  }
})
