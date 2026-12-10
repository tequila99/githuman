import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildWikiGraph,
  sameWikiGraph
} from '../../../src/web/utils/wiki-graph.ts'
import {
  GRAPH_RADIUS_BASE,
  GRAPH_RADIUS_MAX
} from '../../../src/web/constants/graph.ts'
import type { WikiGraph } from '../../../src/shared/wiki/types.ts'

function graph(): WikiGraph {
  return {
    wikiId: 'w',
    nodes: [
      { slug: 'a', title: 'A', kind: 'entity' },
      { slug: 'index', title: 'Index', kind: 'index' },
      { slug: 'b', title: 'B', kind: 'concept' },
      { slug: 'c', title: 'C', kind: 'concept' },
      { slug: 'd', title: 'D', kind: 'entity' }
    ],
    links: [
      [0, 2],
      [2, 0],
      [1, 0],
      [1, 3]
    ]
  }
}

test('index filtering precedes degrees, symmetric neighbors and isolated filtering', () => {
  const input = graph()
  const before = structuredClone(input)
  const all = buildWikiGraph(input, { showIndex: true, showIsolated: true })
  assert.deepEqual(
    all.nodes.map(node => node.inDegree),
    [2, 0, 1, 1, 0]
  )
  assert.equal(all.nodes[1]!.kind, 'index')
  assert.equal(all.links.length, 3)
  for (const [source, targets] of all.neighbors) {
    for (const target of targets) {
      assert.ok(all.neighbors.get(target)!.has(source))
    }
  }
  const filtered = buildWikiGraph(input, {
    showIndex: false,
    showIsolated: false
  })
  assert.deepEqual(
    filtered.nodes.map(node => [node.slug, node.inDegree]),
    [
      ['a', 1],
      ['b', 1]
    ]
  )
  assert.deepEqual(filtered.links, [['a', 'b']])
  assert.deepEqual(
    filtered.neighbors,
    new Map([
      ['a', new Set(['b'])],
      ['b', new Set(['a'])]
    ])
  )
  const isolated = buildWikiGraph(input, {
    showIndex: false,
    showIsolated: true
  })
  assert.deepEqual(
    isolated.nodes.map(node => node.inDegree),
    [1, 1, 0, 0]
  )
  assert.deepEqual(input, before)
})

test('radius is monotonic, starts at base and is bounded', () => {
  const input: WikiGraph = { wikiId: 'w', nodes: [], links: [] }
  for (let i = 0; i < 120; i++) {
    input.nodes.push({ slug: String(i), title: String(i), kind: 'concept' })
  }
  for (let target = 0; target < 120; target++) {
    for (let source = 0; source < target; source++) {
      input.links.push([source, target])
    }
  }
  const { nodes } = buildWikiGraph(input, {
    showIndex: false,
    showIsolated: true
  })
  assert.equal(nodes[0]!.radius, GRAPH_RADIUS_BASE)
  assert.equal(nodes.at(-1)!.radius, GRAPH_RADIUS_MAX)
  nodes.forEach((node, i) => {
    assert.ok(node.radius <= GRAPH_RADIUS_MAX)
    if (i) assert.ok(node.radius >= nodes[i - 1]!.radius)
  })
  assert.deepEqual(
    buildWikiGraph(
      { wikiId: 'w', nodes: [], links: [] },
      { showIndex: true, showIsolated: false }
    ),
    { nodes: [], links: [], neighbors: new Map() }
  )
})

test('sameWikiGraph compares nodes and links in order', () => {
  assert.equal(sameWikiGraph(graph(), graph()), true)
  const renamed = graph()
  renamed.nodes[0] = { ...renamed.nodes[0]!, title: 'A2' }
  assert.equal(sameWikiGraph(graph(), renamed), false)
  const relinked = graph()
  relinked.links[0] = [0, 3]
  assert.equal(sameWikiGraph(graph(), relinked), false)
  assert.equal(sameWikiGraph(graph(), { ...graph(), links: [] }), false)
})
