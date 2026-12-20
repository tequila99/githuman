import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mergeGraphNodes,
  graphCaptionAlpha,
  pinAnchoredNodes,
  pinForDrag,
  unpinNodes,
  planGraphCaptions,
  truncateGraphCaption,
  graphNodeDimmed,
  graphNodeDrawRadius,
  graphNodePointerRadius,
  clampGraphZoom
} from '../../../src/web/utils/graph-layout.ts'
import {
  GRAPH_CAPTION_MIN_PX,
  GRAPH_HIT_MIN_PX,
  GRAPH_ZOOM_MAX,
  GRAPH_ZOOM_MIN,
  GRAPH_RING_GAP,
  GRAPH_NEW_NODE_OFFSET
} from '../../../src/web/constants/graph.ts'
import type {
  GraphLayout,
  GraphNode,
  GraphSimNode
} from '../../../src/web/types/graph.ts'

function node(id: string): GraphNode {
  return { id, caption: id, radius: 4, colorToken: '--color' }
}
const camera = { k: 1, x: 0, y: 0 }

test('merging reuses simulation objects, updates metadata and drops removed nodes', () => {
  const sim: GraphSimNode = { ...node('a'), x: 10, y: 20, vx: 3 }
  const old = new Map([
    ['a', sim],
    ['gone', { ...node('gone') }]
  ])
  const next = mergeGraphNodes(
    old,
    [{ ...node('a'), caption: 'changed' }, node('b')],
    new Map(),
    null
  )
  assert.equal(next.get('a'), sim)
  assert.equal(sim.caption, 'changed')
  assert.equal(sim.vx, 3)
  assert.equal(next.has('gone'), false)
  assert.notEqual(next.get('b'), node('b'))
  const first = mergeGraphNodes(new Map(), [node('a')], new Map(), null)
  assert.equal(first.get('a')!.x, undefined)
})

test('new nodes use placed neighbors or an outer ring deterministically, without mutating layout', () => {
  const layout: GraphLayout = {
    camera,
    positions: new Map([
      ['a', { x: 10, y: 20 }],
      ['b', { x: 30, y: 40 }]
    ])
  }
  const before = structuredClone(layout)
  const neighbors = new Map([['c', new Set(['a', 'b', 'missing'])]])
  const input = ['a', 'b', 'c', 'd'].map(node)
  const result = mergeGraphNodes(new Map(), input, neighbors, layout)
  assert.ok(
    Math.abs(
      Math.hypot(result.get('c')!.x! - 20, result.get('c')!.y! - 30) -
        GRAPH_NEW_NODE_OFFSET
    ) < 1e-8
  )
  assert.ok(
    Math.abs(
      Math.hypot(result.get('d')!.x!, result.get('d')!.y!) - 50 - GRAPH_RING_GAP
    ) < 1e-8
  )
  assert.deepEqual(result, mergeGraphNodes(new Map(), input, neighbors, layout))
  assert.deepEqual(layout, before)
})

test('captions and hover depend on screen radius and direct adjacency', () => {
  assert.equal(graphCaptionAlpha(1, 1), 0)
  assert.equal(graphCaptionAlpha(1, GRAPH_CAPTION_MIN_PX), 1)
  assert.ok(graphCaptionAlpha(1, GRAPH_CAPTION_MIN_PX - 2) > 0)
  const neighbors = new Map([['a', new Set(['b'])]])
  assert.equal(graphNodeDimmed('a', 'a', neighbors), false)
  assert.equal(graphNodeDimmed('b', 'a', neighbors), false)
  assert.equal(graphNodeDimmed('c', 'a', neighbors), true)
  assert.equal(graphNodeDimmed('c', null, neighbors), false)
})

const make = (id: string, x: number, radius: number): GraphSimNode => ({
  id,
  caption: id,
  radius,
  x,
  y: 0,
  colorToken: '--c'
})

test('caption planner drops overlapping captions and keeps larger nodes', () => {
  const nodes = [make('small', 5, 10), make('big', 0, 20), make('far', 500, 10)]
  const bounds = { minX: -1e4, maxX: 1e4, minY: -1e4, maxY: 1e4 }
  const plans = planGraphCaptions(nodes, 1, null, new Map(), bounds, () => 80)
  assert.deepEqual(
    plans.map(plan => plan.node.id),
    ['big', 'far']
  )
  const hover = planGraphCaptions(
    nodes,
    1,
    'small',
    new Map([['small', new Set(['big'])]]),
    bounds,
    () => 80
  )
  assert.deepEqual(
    hover.map(plan => plan.node.id),
    ['small']
  )
})

test('long captions are truncated with an ellipsis', () => {
  assert.equal(truncateGraphCaption('short'), 'short')
  const cut = truncateGraphCaption('x'.repeat(60))
  assert.equal(cut.length, 28)
  assert.ok(cut.endsWith('…'))
})

test('pin helpers hold known nodes and release the neighbors of a dragged node', () => {
  const nodes = ['a', 'b', 'c'].map(
    (id, index) => ({ id, x: index, y: index, radius: 1 }) as GraphSimNode
  )
  pinAnchoredNodes(nodes, new Set(['a', 'b']))
  assert.deepEqual(
    nodes.map(item => item.fx),
    [0, 1, undefined]
  )
  pinForDrag(nodes, 'a', new Map([['a', new Set(['b'])]]))
  assert.equal(nodes[1]!.fx, undefined)
  assert.equal(nodes[2]!.fx, 2)
  unpinNodes(nodes)
  assert.ok(nodes.every(item => item.fx === undefined && item.fy === undefined))
})

test('node draw radius keeps its screen size above scale 1 and shrinks below it', () => {
  assert.equal(graphNodeDrawRadius(8, 0.5), 8)
  assert.equal(graphNodeDrawRadius(8, 1), 8)
  assert.equal(graphNodeDrawRadius(8, 4), 2)
  // On screen: 8 * 0.5 = 4 px below scale 1, 8 px at scale 1, 8 px at scale 4.
  assert.equal(graphNodeDrawRadius(8, 0.5) * 0.5, 4)
  assert.equal(graphNodeDrawRadius(8, 4) * 4, 8)
})

test('pointer radius is never smaller than the minimum hit size on screen', () => {
  assert.equal(graphNodePointerRadius(4, 1) * 1, GRAPH_HIT_MIN_PX)
  assert.equal(graphNodePointerRadius(4, 4) * 4, GRAPH_HIT_MIN_PX)
  assert.equal(graphNodePointerRadius(32, 1), 32)
  assert.equal(graphNodePointerRadius(32, 0.5), 32)
})

test('zoom is limited to the configured range', () => {
  assert.equal(clampGraphZoom(1e-6), GRAPH_ZOOM_MIN)
  assert.equal(clampGraphZoom(1e6), GRAPH_ZOOM_MAX)
  assert.equal(clampGraphZoom(1), 1)
})

test('caption box sits under the drawn radius, not the nominal one', () => {
  const nodes = [make('top', 0, 20), make('below', 0, 4)]
  nodes[1]!.y = 10
  const bounds = { minX: -1e4, maxX: 1e4, minY: -1e4, maxY: 1e4 }
  const plans = planGraphCaptions(nodes, 4, null, new Map(), bounds, () => 40)
  assert.deepEqual(
    plans.map(plan => plan.node.id),
    ['top', 'below']
  )
})
