import { computed, watch } from 'vue'
import {
  useRoute,
  useRouter,
  type RouteLocationNormalizedLoaded,
  type RouteLocationRaw,
  type Router
} from 'vue-router'
import {
  enqueueWorkspaceNavigation,
  useWorkspaceNavigation
} from '@/composables/use-workspace-navigation'
import { usePreviewStore } from '@/stores/windows/preview-store'
import { useWikiGraphStore } from '@/stores/wiki-graph-store'
import type { useWikiStore } from '@/stores/wiki-store'
import type { WikiLinkTarget } from '@/utils/markdown'

// Query key and value of the graph view of a wiki without a slug (ADR 0161).
const VIEW_QUERY = 'wikiView'
const GRAPH_VIEW = 'graph'

export type WikiView = 'article' | 'graph' | 'grid'

/** A route without a slug selects the wiki folder or its graph; with a slug it opens a page. */
export function pageRoute(
  wikiId: string,
  slug?: string,
  heading?: string | null,
  graph?: boolean
) {
  return {
    name: 'wiki-page',
    params: slug ? { wikiId, slug } : { wikiId },
    ...(heading ? { hash: '#' + encodeURIComponent(heading) } : {}),
    ...(graph && !slug ? { query: { [VIEW_QUERY]: GRAPH_VIEW } } : {})
  }
}

/** The view that a route shows: a slug wins, then the graph query. */
export function wikiView(
  route: Pick<RouteLocationNormalizedLoaded, 'params' | 'query'>
): WikiView {
  if (typeof route.params.slug === 'string' && route.params.slug) {
    return 'article'
  }
  return route.query[VIEW_QUERY] === GRAPH_VIEW ? 'graph' : 'grid'
}

type GraphPrefs = Pick<
  ReturnType<typeof useWikiGraphStore>,
  'stateOf' | 'setEnabled' | 'noteArticle'
>
type WikiRoutingStore = Pick<
  ReturnType<typeof useWikiStore>,
  'wikiId' | 'wikis' | 'loaded' | 'validSlugs' | 'open'
>

/** The wiki navigation without component context: tests give the router and the stores. */
export function createWikiRouting(options: {
  router: Router
  store: WikiRoutingStore
  graph: GraphPrefs
  narrow: () => boolean
}) {
  const { router, store, graph } = options

  function param(name: string): string | null {
    const value = router.currentRoute.value.params[name]
    return typeof value === 'string' && value ? value : null
  }
  function openWiki(id: string) {
    return enqueueWorkspaceNavigation(router, () =>
      pageRoute(id, undefined, undefined, graph.stateOf(id).enabled)
    )
  }
  /** In the narrow workspace the content pane shows the new view (ADR 0081). */
  function contentQuery(): Record<string, string> {
    return options.narrow() ? { uiPane: 'content' } : {}
  }
  function openGraph(id: string) {
    graph.setEnabled(id, true)
    return enqueueWorkspaceNavigation(router, (): RouteLocationRaw => ({
      ...pageRoute(id),
      query: {
        ...router.currentRoute.value.query,
        [VIEW_QUERY]: GRAPH_VIEW,
        ...contentQuery()
      }
    }))
  }
  function closeGraph(id: string) {
    graph.setEnabled(id, false)
    return enqueueWorkspaceNavigation(router, (): RouteLocationRaw => {
      const last = graph.stateOf(id).lastSlug
      const slug = last && store.validSlugs.has(last) ? last : undefined
      const { [VIEW_QUERY]: _view, ...rest } = router.currentRoute.value.query
      return { ...pageRoute(id, slug), query: { ...rest, ...contentQuery() } }
    })
  }

  const stops = [
    watch(
      () =>
        [
          param('wikiId'),
          param('slug'),
          wikiView(router.currentRoute.value)
        ] as const,
      ([wikiId, slug, view]) => {
        void store.open(wikiId, wikiId ? slug : null)
        if (!wikiId) return
        if (slug) {
          graph.noteArticle(wikiId, slug)
        } else {
          graph.setEnabled(wikiId, view === 'graph')
        }
      },
      { immediate: true }
    ),
    // Without a selected wiki the first folder opens, so the section is never empty by accident.
    watch(
      () => [store.loaded, store.wikis.length] as const,
      () => {
        const first = store.wikis[0]
        if (store.loaded && !param('wikiId') && first) {
          void router.replace(
            pageRoute(
              first.id,
              undefined,
              undefined,
              graph.stateOf(first.id).enabled
            )
          )
        }
      },
      { immediate: true }
    )
  ]

  return {
    openWiki,
    openGraph,
    closeGraph,
    view: () => wikiView(router.currentRoute.value),
    stop: () => stops.forEach(stop => stop())
  }
}

/** Route helpers and URL synchronization of the wiki page. */
export function useWikiRouting(store: ReturnType<typeof useWikiStore>) {
  const route = useRoute()
  const router = useRouter()
  const preview = usePreviewStore()
  const workspace = useWorkspaceNavigation()
  const graph = useWikiGraphStore()
  const routing = createWikiRouting({
    router,
    store,
    graph,
    narrow: () => workspace.narrow.value
  })

  function wikiLink(target: string, heading: string | null): WikiLinkTarget {
    const id = store.wikiId ?? ''
    return {
      href: router.resolve(pageRoute(id, target, heading)).href,
      resolved: store.validSlugs.has(target)
    }
  }
  /** In the narrow workspace a chosen page also shows the content pane (ADR 0081). */
  function openPage(slug: string, wikiId?: string, heading?: string | null) {
    const id = wikiId ?? store.wikiId
    if (!id) return
    void enqueueWorkspaceNavigation(router, () => ({
      ...pageRoute(id, slug, heading),
      query: workspace.narrow.value ? { uiPane: 'content' } : {}
    }))
  }
  function openSnapshot(file: string) {
    if (!store.wikiId) return
    preview.open(
      'markdown',
      { type: 'wiki-snapshot', wikiId: store.wikiId, file },
      { title: file }
    )
  }

  return {
    wikiLink,
    openWiki: (id: string) => void routing.openWiki(id),
    openGraph: (id: string) => void routing.openGraph(id),
    closeGraph: (id: string) => void routing.closeGraph(id),
    openPage,
    openSnapshot,
    view: computed(() => wikiView(route))
  }
}
