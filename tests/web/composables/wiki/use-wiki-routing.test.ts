import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reactive } from 'vue'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { createPinia, setActivePinia } from 'pinia'
import {
  createWikiRouting,
  pageRoute,
  wikiView
} from '@/composables/wiki/use-wiki-routing'
import { useWikiGraphStore } from '@/stores/wiki-graph-store'

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

async function setup(narrow = false, slugs: string[] = ['alpha']) {
  setActivePinia(createPinia())
  const router: Router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/wiki/:wikiId/:slug?', name: 'wiki-page', component: {} }]
  })
  const store = reactive({
    wikiId: null as string | null,
    wikis: [{ id: A }, { id: B }] as { id: string }[],
    loaded: true,
    validSlugs: new Set(slugs),
    async open(id: string | null) {
      store.wikiId = id
    }
  })
  const graph = useWikiGraphStore()
  const routing = createWikiRouting({
    router,
    store: store as never,
    graph,
    narrow: () => narrow
  })
  await router.push(pageRoute(A))
  await router.isReady()
  return { router, graph, routing }
}
const full = (router: Router) => router.currentRoute.value.fullPath

test('pageRoute adds the graph query only without a slug; wikiView reads it', async () => {
  assert.deepEqual(pageRoute(A, undefined, undefined, true).query, {
    wikiView: 'graph'
  })
  assert.equal('query' in pageRoute(A, 'alpha', 'h', true), false)
  assert.equal(
    wikiView({ params: { wikiId: A }, query: { wikiView: 'graph' } }),
    'graph'
  )
  assert.equal(
    wikiView({
      params: { wikiId: A, slug: 's' },
      query: { wikiView: 'graph' }
    }),
    'article'
  )
})

test('graph → node → back keeps the toggle on', async () => {
  const { router, graph, routing } = await setup()
  await routing.openGraph(A)
  assert.equal(graph.stateOf(A).enabled, true)
  await router.push(pageRoute(A, 'alpha'))
  assert.equal(graph.stateOf(A).lastSlug, 'alpha')
  router.back()
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(wikiView(router.currentRoute.value), 'graph')
  assert.equal(graph.stateOf(A).enabled, true)
})

test('grid → enable → back returns to the grid with the toggle off', async () => {
  const { router, graph, routing } = await setup()
  await routing.openGraph(A)
  router.back()
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(wikiView(router.currentRoute.value), 'grid')
  assert.equal(graph.stateOf(A).enabled, false)
})

test('closing the graph shows the last article, or the grid when it is gone', async () => {
  const { router, graph, routing } = await setup()
  await router.push(pageRoute(A, 'alpha'))
  await routing.openGraph(A)
  await routing.closeGraph(A)
  assert.equal(full(router), `/wiki/${A}/alpha`)
  graph.noteArticle(A, 'gone')
  await routing.openGraph(A)
  await routing.closeGraph(A)
  assert.equal(full(router), `/wiki/${A}`)
  assert.equal(graph.stateOf(A).enabled, false)
})

test('openWiki keeps the mode of each wiki; a direct graph URL enables the toggle', async () => {
  const { router, graph, routing } = await setup()
  await routing.openGraph(A)
  await routing.openWiki(B)
  assert.equal(wikiView(router.currentRoute.value), 'grid')
  await routing.openWiki(A)
  assert.equal(wikiView(router.currentRoute.value), 'graph')
  await router.push(`/wiki/${B}?wikiView=graph`)
  assert.equal(graph.stateOf(B).enabled, true)
})

test('the narrow workspace shows the content pane when the toggle changes', async () => {
  const { router, routing } = await setup(true)
  await routing.openGraph(A)
  assert.equal(router.currentRoute.value.query.uiPane, 'content')
  assert.equal(router.currentRoute.value.query.wikiView, 'graph')
  await router.replace({ query: { wikiView: 'graph', uiPane: 'tree' } })
  await router.replace({ query: { wikiView: 'graph', uiPane: 'content' } })
  assert.equal(wikiView(router.currentRoute.value), 'graph')
  await routing.closeGraph(A)
  assert.equal(router.currentRoute.value.query.uiPane, 'content')
  assert.equal(router.currentRoute.value.query.wikiView, undefined)
})
