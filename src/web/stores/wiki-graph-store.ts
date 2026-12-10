import { shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { wikiApi } from '@/api/wiki'
import type { WikiGraph } from '@/api/types'
import type { GraphLayout } from '@/types/graph'
import { singleFlight } from '@/utils/single-flight'
import { errorMessage } from '@/utils/error-message'
import { sameWikiGraph } from '@/utils/wiki-graph'

export interface WikiGraphState {
  /** The graph toggle: follows the URL of the wiki without a slug (ADR 0161). */
  enabled: boolean
  /** Last article shown for this wiki; the toggle shows it when it turns off. */
  lastSlug: string | null
  showIndex: boolean
  showIsolated: boolean
  layout: GraphLayout | null
  graph: WikiGraph | null
  /** The data may be older than the wiki: the next attach reads it again. */
  stale: boolean
  error: string | null
}

const EMPTY_STATE: WikiGraphState = {
  enabled: false,
  lastSlug: null,
  showIndex: false,
  showIsolated: true,
  layout: null,
  graph: null,
  stale: false,
  error: null
}

/**
 * Memory-only state of the wiki graph of each wiki (ADR 0161). It does not
 * import the wiki store: the page lifecycle calls both stores.
 */
export const useWikiGraphStore = defineStore('wiki-graph', () => {
  const states = shallowRef(new Map<string, WikiGraphState>())
  // The wiki whose WikiGraphView is mounted now, and the load generation.
  // A hidden narrow pane keeps the view, so its graph data stays current.
  const activeWikiId = shallowRef<string | null>(null)
  let generation = 0

  function stateOf(id: string): WikiGraphState {
    return states.value.get(id) ?? EMPTY_STATE
  }
  function patch(id: string, change: Partial<WikiGraphState>) {
    const next = new Map(states.value)
    next.set(id, { ...stateOf(id), ...change })
    states.value = next
  }

  function setEnabled(id: string, enabled: boolean) {
    if (stateOf(id).enabled !== enabled || !states.value.has(id)) {
      patch(id, { enabled })
    }
  }
  function noteArticle(id: string, slug: string) {
    if (stateOf(id).lastSlug !== slug) patch(id, { lastSlug: slug })
  }
  function setFilters(
    id: string,
    filters: { showIndex?: boolean; showIsolated?: boolean }
  ) {
    patch(id, filters)
  }
  function saveLayout(id: string, layout: GraphLayout) {
    // A wiki that left the catalog must not come back through a late unmount.
    if (states.value.has(id)) patch(id, { layout })
  }

  const load = singleFlight(async () => {
    const id = activeWikiId.value
    if (!id) return
    const mark = generation
    try {
      const graph = await wikiApi.graph(id)
      if (id !== activeWikiId.value || mark !== generation) return
      // Equal data keeps the old object, so the canvas does not rebuild the graph.
      const previous = stateOf(id).graph
      patch(id, {
        graph: previous && sameWikiGraph(previous, graph) ? previous : graph,
        stale: false,
        error: null
      })
    } catch (err) {
      // A failed background refresh keeps the last graph on screen.
      if (id === activeWikiId.value && mark === generation) {
        patch(id, { error: errorMessage(err) })
      }
    }
  })

  /** WikiGraphView of this wiki mounts: read the graph when it is missing or stale. */
  function attach(id: string): Promise<void> {
    activeWikiId.value = id
    generation++
    const state = stateOf(id)
    return state.graph && !state.stale ? Promise.resolve() : load()
  }
  function detach(id: string) {
    if (activeWikiId.value !== id) return
    activeWikiId.value = null
    generation++
  }

  /** Batch of wiki:changed keys; a null key is an event without a wiki. */
  async function changed(keys: readonly (string | null)[]) {
    let reload = false
    for (const key of new Set(keys)) {
      if (key === null || !states.value.has(key)) continue
      patch(key, { stale: true })
      reload ||= key === activeWikiId.value
    }
    if (reload) await load()
  }
  /** Without a subscription events may be lost: every graph is stale. */
  function markAllStale() {
    const next = new Map<string, WikiGraphState>()
    for (const [id, state] of states.value) {
      next.set(id, { ...state, stale: true })
    }
    states.value = next
  }
  /** After an SSE reconnect events may have been lost: read the active graph again. */
  async function catchUp() {
    markAllStale()
    if (activeWikiId.value) await load()
  }
  /** Drops the state of wikis that left the catalog. */
  function prune(ids: readonly string[]) {
    const keep = new Set(ids)
    if (![...states.value.keys()].some(id => !keep.has(id))) return
    const next = new Map<string, WikiGraphState>()
    for (const [id, state] of states.value) {
      if (keep.has(id)) next.set(id, state)
    }
    states.value = next
  }

  return {
    states,
    activeWikiId,
    stateOf,
    setEnabled,
    noteArticle,
    setFilters,
    saveLayout,
    attach,
    detach,
    load,
    changed,
    markAllStale,
    catchUp,
    prune
  }
})
