import { test } from 'node:test'
import assert from 'node:assert/strict'
import { graphFixture } from '../helpers/wiki-graph.ts'
import { parseWikiLinks } from '../../../src/shared/wiki/links.ts'

test('graph filters pages and exact targets, deduplicates and sorts directed links', async t => {
  const f = await graphFixture()
  t.after(() => f.close())
  f.put('b', ['a'], { type: 'entity' })
  f.put('a', ['b', 'b', 'a', 'missing', 'B', ' b', 'source', 'invalid'])
  f.put('index', ['a', 'log'], { system: true, type: null })
  for (const type of ['source', 'synthesis', 'answer'] as const) {
    f.put(type, ['a'], { type })
  }
  f.put('log', ['a'], { system: true })
  f.put('log-2026-12', ['a'], { system: true })
  f.put('invalid', ['a'], { valid: false })
  const graph = await f.service.graph(f.wiki.id)
  assert.deepEqual(graph, {
    wikiId: f.wiki.id,
    nodes: [
      { slug: 'a', title: 'a', kind: 'concept' },
      { slug: 'b', title: 'b', kind: 'entity' },
      { slug: 'index', title: 'index', kind: 'index' }
    ],
    links: [
      [0, 1],
      [1, 0],
      [2, 0]
    ]
  })
  assert.deepEqual(await f.service.graph(f.wiki.id), graph)
})

test('graph accepts parsed heading and label targets and excludes invalid or absent index', async t => {
  const f = await graphFixture()
  t.after(() => f.close())
  const targets = parseWikiLinks('[[b#heading]] [[b|label]]').map(
    link => link.target
  )
  f.put('a', targets)
  f.put('b')
  f.put('index', ['a'], { system: true, type: null, valid: false })
  assert.deepEqual((await f.service.graph(f.wiki.id)).links, [[0, 1]])
  f.repo.deletePage(f.wiki.id, 'index')
  assert.equal((await f.service.graph(f.wiki.id)).nodes.length, 2)
})

test('graph of system pages contains only valid index and uses pages errors', async t => {
  const f = await graphFixture()
  t.after(() => f.close())
  f.put('index', ['log'], { system: true, type: null })
  f.put('log', [], { system: true })
  assert.deepEqual(await f.service.graph(f.wiki.id), {
    wikiId: f.wiki.id,
    nodes: [{ slug: 'index', title: 'index', kind: 'index' }],
    links: []
  })
  for (const id of ['missing', f.wiki.id]) {
    if (id === f.wiki.id) {
      f.db
        .prepare("UPDATE wiki_catalog SET state='deleting' WHERE id=?")
        .run(id)
    }
    const pageError = await f.service.pages(id).catch(error => error)
    await assert.rejects(f.service.graph(id), {
      code: pageError.code,
      message: pageError.message
    })
  }
})

test('graph order follows slug code units rather than titles or locale', async t => {
  const f = await graphFixture()
  t.after(() => f.close())
  f.put('b', ['Z'], { title: 'A' })
  f.put('a', ['b'], { title: 'B' })
  f.put('Z', ['a'], { title: 'C' })
  const graph = await f.service.graph(f.wiki.id)
  assert.deepEqual(
    graph.nodes.map(node => node.slug),
    ['Z', 'a', 'b']
  )
  assert.deepEqual(graph.links, [
    [0, 1],
    [1, 2],
    [2, 0]
  ])
})
