import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { wikiApi } from '@/api/wiki'
import { useWikiGraphStore } from '@/stores/wiki-graph-store'
import type { WikiGraph } from '@/api/types'

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function graph(wikiId: string, titles: string[] = ['x']): WikiGraph {
  return {
    wikiId,
    nodes: titles.map(title => ({ slug: title, title, kind: 'entity' })),
    links: []
  }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => (resolve = done))
  return { promise, resolve }
}

test('an event of the active wiki makes one request; a batch during a request makes one more', async t => {
  setActivePinia(createPinia())
  let calls = 0
  const gate = deferred<WikiGraph>()
  t.mock.method(wikiApi, 'graph', async (id: string) => {
    calls++
    return calls === 2 ? gate.promise : graph(id)
  })
  const store = useWikiGraphStore()
  await store.attach(A)
  assert.equal(calls, 1)
  const first = store.changed([A])
  const second = store.changed([A, A])
  gate.resolve(graph(A, ['y']))
  await Promise.all([first, second])
  assert.equal(calls, 3)
})

test('an event of another wiki marks it stale without a request; attach reads it', async t => {
  setActivePinia(createPinia())
  let calls = 0
  t.mock.method(wikiApi, 'graph', async (id: string) => {
    calls++
    return graph(id)
  })
  const store = useWikiGraphStore()
  store.setEnabled(B, true)
  await store.changed([B])
  assert.equal(calls, 0)
  assert.equal(store.stateOf(B).stale, true)
  await store.attach(B)
  assert.equal(calls, 1)
  assert.equal(store.stateOf(B).stale, false)
})

test('an event without a wiki makes no request; a catch-up marks all stale and reads the active one', async t => {
  setActivePinia(createPinia())
  let calls = 0
  t.mock.method(wikiApi, 'graph', async (id: string) => {
    calls++
    return graph(id)
  })
  const store = useWikiGraphStore()
  store.setEnabled(B, true)
  await store.attach(A)
  await store.changed([null])
  assert.equal(calls, 1)
  await store.catchUp()
  assert.equal(calls, 2)
  assert.equal(store.stateOf(B).stale, true)
  assert.equal(store.stateOf(A).stale, false)
})

test('a stale response after a wiki switch is dropped', async t => {
  setActivePinia(createPinia())
  const gate = deferred<WikiGraph>()
  t.mock.method(wikiApi, 'graph', async (id: string) =>
    id === A ? gate.promise : graph(id)
  )
  const store = useWikiGraphStore()
  const slow = store.attach(A)
  store.detach(A)
  const next = store.attach(B)
  gate.resolve(graph(A))
  await Promise.all([slow, next])
  assert.equal(store.stateOf(A).graph, null)
  assert.equal(store.stateOf(B).graph?.wikiId, B)
})

test('a background error keeps the last graph', async t => {
  setActivePinia(createPinia())
  let fail = false
  t.mock.method(wikiApi, 'graph', async (id: string) => {
    if (fail) throw new Error('boom')
    return graph(id)
  })
  const store = useWikiGraphStore()
  await store.attach(A)
  fail = true
  await store.changed([A])
  assert.equal(store.stateOf(A).error, 'boom')
  assert.ok(store.stateOf(A).graph)
})

test('prune drops only wikis that left the catalog; saveLayout writes the given wiki', () => {
  setActivePinia(createPinia())
  const store = useWikiGraphStore()
  store.setEnabled(A, true)
  store.setEnabled(B, true)
  const layout = { positions: new Map(), camera: { k: 1, x: 0, y: 0 } }
  store.saveLayout(B, layout)
  store.prune([B])
  assert.equal(store.states.has(A), false)
  assert.equal(store.stateOf(B).layout, layout)
})

test('markAllStale makes the next attach read the graph; saveLayout ignores a pruned wiki', async t => {
  setActivePinia(createPinia())
  let calls = 0
  t.mock.method(wikiApi, 'graph', async (id: string) => {
    calls++
    return graph(id)
  })
  const store = useWikiGraphStore()
  await store.attach(A)
  store.detach(A)
  store.markAllStale()
  await store.attach(A)
  assert.equal(calls, 2)
  store.prune([])
  store.saveLayout(A, { positions: new Map(), camera: { k: 1, x: 0, y: 0 } })
  assert.equal(store.states.has(A), false)
})

test('an equal response keeps the graph object; a changed one replaces it', async t => {
  setActivePinia(createPinia())
  let titles = ['x']
  t.mock.method(wikiApi, 'graph', async (id: string) => graph(id, titles))
  const store = useWikiGraphStore()
  await store.attach(A)
  const first = store.stateOf(A).graph
  await store.changed([A])
  assert.equal(store.stateOf(A).graph, first)
  assert.equal(store.stateOf(A).stale, false)
  titles = ['y']
  await store.changed([A])
  assert.notEqual(store.stateOf(A).graph, first)
  assert.equal(store.stateOf(A).graph?.nodes[0]?.title, 'y')
})
