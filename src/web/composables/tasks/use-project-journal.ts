import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import type { JournalSearchEntry, JournalSearchInput } from '@/api/types'
import { taskJournalApi } from '@/api/task-journal'
import { singleFlight } from '@/utils/single-flight'
import { useServerEvents } from '@/composables/use-server-events'
import { errorMessage } from '@/utils/error-message'

export function useProjectJournal(
  input: () => JournalSearchInput,
  visible: () => boolean
) {
  const items = shallowRef<JournalSearchEntry[]>([])
  const agentNames = shallowRef<string[]>([])
  const models = shallowRef<string[]>([])
  const optionsLoading = shallowRef(false)
  const optionsError = shallowRef<string | null>(null)
  const storeId = shallowRef<string | null>(null)
  const nextBefore = shallowRef<number | null>(null)
  const loading = shallowRef(false)
  const loadingOlder = shallowRef(false)
  const error = shallowRef<string | null>(null)
  const hasUpdates = shallowRef(false)
  const loaded = shallowRef(false)
  let through: number | undefined
  let generation = 0
  let invalidation = 0
  let controller: AbortController | undefined
  let disposed = false
  let retryOlder = false
  let optionsScope = ''
  let optionsStale = true
  let optionsWanted = false
  let optionsGeneration = 0
  let optionsController: AbortController | undefined
  const key = computed(() => JSON.stringify(input()))

  async function load(older: boolean) {
    if (
      disposed ||
      !visible() ||
      (older && (loading.value || nextBefore.value === null))
    ) {
      return
    }
    retryOlder = older
    const mine = ++generation
    const covered = invalidation
    controller?.abort()
    const request = new AbortController()
    controller = request
    const query = {
      ...input(),
      ...(storeId.value ? { storeId: storeId.value } : {})
    }
    if (older) {
      query.beforeSeq = nextBefore.value!
      if (through !== undefined) query.throughSeq = through
    }
    loading.value = true
    loadingOlder.value = older
    error.value = null
    try {
      const page = await taskJournalApi.search(query, request.signal)
      if (disposed || mine !== generation) return
      if (query.storeId && page.storeId !== query.storeId) {
        throw new Error('Journal belongs to another project. Reload the page.')
      }
      items.value = older
        ? [
            ...new Map(
              [...items.value, ...page.items].map(entry => [entry.id, entry])
            ).values()
          ]
        : page.items
      storeId.value = page.storeId
      nextBefore.value = page.nextBeforeSeq
      through = page.throughSeq
      loaded.value = true
      if (!older) hasUpdates.value = covered !== invalidation
    } catch (cause) {
      if (!disposed && mine === generation) error.value = errorMessage(cause)
    } finally {
      if (!disposed && mine === generation) {
        loading.value = false
        loadingOlder.value = false
      }
    }
  }
  const readFilterOptions = singleFlight(async () => {
    const mine = optionsGeneration
    const request = new AbortController()
    optionsController?.abort()
    optionsController = request
    const { taskId } = input()
    const scopeStore = storeId.value ?? input().storeId
    optionsLoading.value = true
    optionsError.value = null
    try {
      const result = await taskJournalApi.filterOptions(
        {
          ...(scopeStore ? { storeId: scopeStore } : {}),
          ...(taskId ? { taskId } : {})
        },
        request.signal
      )
      if (disposed || mine !== optionsGeneration) return
      if (storeId.value && result.storeId !== storeId.value) {
        throw new Error('Journal belongs to another project. Reload the page.')
      }
      agentNames.value = result.agentNames
      models.value = result.models
      optionsStale = false
    } catch (cause) {
      if (!disposed && mine === optionsGeneration) {
        optionsError.value = errorMessage(cause)
      }
    } finally {
      if (!disposed && mine === optionsGeneration) optionsLoading.value = false
    }
  })
  // The filter lists change only with the task scope or a new entry, so the
  // dialog asks for them on open instead of every page.
  // While the dialog is open, a hidden pane or a new entry loads them again later.
  function loadFilterOptions() {
    if (
      !optionsWanted ||
      !visible() ||
      (!optionsStale && !optionsError.value)
    ) {
      return Promise.resolve()
    }
    return readFilterOptions()
  }
  function openFilterOptions() {
    optionsWanted = true
    return loadFilterOptions()
  }
  function closeFilterOptions() {
    optionsWanted = false
  }
  function resetFilterOptions() {
    const scope = JSON.stringify([input().storeId, input().taskId])
    if (scope === optionsScope) return
    optionsScope = scope
    optionsGeneration++
    optionsController?.abort()
    agentNames.value = []
    models.value = []
    optionsLoading.value = false
    optionsError.value = null
    optionsStale = true
    void loadFilterOptions()
  }
  function reset() {
    generation++
    controller?.abort()
    items.value = []
    nextBefore.value = null
    through = undefined
    loading.value = false
    loadingOlder.value = false
    loaded.value = false
    error.value = null
    resetFilterOptions()
    // A changed explicit store must never inherit the old pagination identity.
    if (input().storeId && input().storeId !== storeId.value) {
      storeId.value = null
    }
    void load(false)
  }
  watch(key, reset, { immediate: true, flush: 'sync' })
  watch(visible, shown => {
    if (shown && !loaded.value && !loading.value) void load(false)
    if (shown) void loadFilterOptions()
  })
  const events = useServerEvents(
    ['task-journal:changed', 'artifacts:changed'],
    () => {
      invalidation++
      optionsStale = true
      hasUpdates.value = true
      void loadFilterOptions()
    }
  )
  onScopeDispose(() => {
    disposed = true
    generation++
    optionsGeneration++
    controller?.abort()
    optionsController?.abort()
    events.close()
  })
  return {
    items,
    agentNames,
    models,
    optionsLoading,
    optionsError,
    openFilterOptions,
    closeFilterOptions,
    storeId,
    nextBefore,
    loading,
    loadingOlder,
    error,
    hasUpdates,
    loaded,
    refresh: () => load(false),
    older: () => load(true),
    retry: () => load(retryOlder)
  }
}
