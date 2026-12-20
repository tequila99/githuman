import { fnv1a } from '../../shared/utils/fnv1a.ts'
import {
  GRAPH_CAPTION_FADE_PX,
  GRAPH_CAPTION_GAP_PX,
  GRAPH_CAPTION_LINE_PX,
  GRAPH_CAPTION_MAX_CHARS,
  GRAPH_CAPTION_MAX_COUNT,
  GRAPH_CAPTION_MIN_PX,
  GRAPH_CAPTION_OFFSET_PX,
  GRAPH_HIT_MIN_PX,
  GRAPH_NEW_NODE_OFFSET,
  GRAPH_RING_GAP,
  GRAPH_ZOOM_MAX,
  GRAPH_ZOOM_MIN
} from '@/constants/graph'
import type {
  GraphLayout,
  GraphNode,
  GraphPosition,
  GraphSimNode
} from '@/types/graph'

export function mergeGraphNodes(
  previous: Map<string, GraphSimNode>,
  incoming: readonly GraphNode[],
  neighbors: ReadonlyMap<string, ReadonlySet<string>>,
  layout: GraphLayout | null
): Map<string, GraphSimNode> {
  const result = new Map<string, GraphSimNode>()
  const placed = new Map<string, GraphPosition>()
  for (const node of incoming) {
    const existing = previous.get(node.id)
    const saved = layout?.positions.get(node.id)
    const sim = existing ? Object.assign(existing, node) : { ...node, ...saved }
    result.set(node.id, sim)
    if (Number.isFinite(sim.x) && Number.isFinite(sim.y)) {
      placed.set(node.id, { x: sim.x!, y: sim.y! })
    }
  }
  if (!placed.size) return result
  const ring =
    Math.max(
      ...[...placed.values()].map(point => Math.hypot(point.x, point.y))
    ) + GRAPH_RING_GAP
  for (const [id, node] of result) {
    if (placed.has(id)) continue
    const points = [...(neighbors.get(id) ?? [])].flatMap(neighbor => {
      const point = placed.get(neighbor)
      return point ? [point] : []
    })
    const angle = (fnv1a(id) / 4294967296) * Math.PI * 2
    if (points.length) {
      node.x =
        points.reduce((sum, point) => sum + point.x, 0) / points.length +
        Math.cos(angle) * GRAPH_NEW_NODE_OFFSET
      node.y =
        points.reduce((sum, point) => sum + point.y, 0) / points.length +
        Math.sin(angle) * GRAPH_NEW_NODE_OFFSET
    } else {
      node.x = Math.cos(angle) * ring
      node.y = Math.sin(angle) * ring
    }
  }
  return result
}

export interface GraphCaptionBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export interface GraphCaptionPlan {
  node: GraphSimNode
  text: string
  width: number
  alpha: number
}

export function truncateGraphCaption(text: string): string {
  return text.length > GRAPH_CAPTION_MAX_CHARS
    ? `${text.slice(0, GRAPH_CAPTION_MAX_CHARS - 1).trimEnd()}…`
    : text
}

// Above scale 1 nodes keep their screen size; below it they shrink with the scale.
export function graphNodeDrawRadius(radius: number, scale: number): number {
  return radius / Math.max(scale, 1)
}

// Pointer target in graph units. It never falls below GRAPH_HIT_MIN_PX on screen.
export function graphNodePointerRadius(radius: number, scale: number): number {
  return Math.max(graphNodeDrawRadius(radius, scale), GRAPH_HIT_MIN_PX / scale)
}

export function clampGraphZoom(scale: number): number {
  return Math.min(GRAPH_ZOOM_MAX, Math.max(GRAPH_ZOOM_MIN, scale))
}

export function graphCaptionAlpha(radius: number, scale: number): number {
  const start = GRAPH_CAPTION_MIN_PX - GRAPH_CAPTION_FADE_PX
  return Math.min(
    1,
    Math.max(0, (radius * scale - start) / GRAPH_CAPTION_FADE_PX)
  )
}

/**
 * Choose captions that fit without overlap. Large nodes win, and the hovered
 * node and its neighbors replace all other captions. Boxes are compared in
 * screen pixels, so zooming in frees space for more captions.
 */
export function planGraphCaptions(
  nodes: Iterable<GraphSimNode>,
  scale: number,
  hovered: string | null,
  neighbors: ReadonlyMap<string, ReadonlySet<string>>,
  bounds: GraphCaptionBounds,
  measure: (text: string) => number
): GraphCaptionPlan[] {
  const related = hovered === null ? null : neighbors.get(hovered)
  const candidates: { node: GraphSimNode; alpha: number; rank: number }[] = []
  for (const node of nodes) {
    const x = node.x ?? 0
    const y = node.y ?? 0
    if (
      x < bounds.minX ||
      x > bounds.maxX ||
      y < bounds.minY ||
      y > bounds.maxY
    ) {
      continue
    }
    if (hovered === null) {
      const alpha = graphCaptionAlpha(node.radius, scale)
      if (alpha > 0) candidates.push({ node, alpha, rank: 0 })
    } else if (node.id === hovered) {
      candidates.push({ node, alpha: 1, rank: 2 })
    } else if (related?.has(node.id)) {
      candidates.push({ node, alpha: 1, rank: 1 })
    }
  }
  candidates.sort(
    (a, b) =>
      b.rank - a.rank ||
      b.node.radius - a.node.radius ||
      a.node.id.localeCompare(b.node.id)
  )
  const boxes: { left: number; right: number; top: number; bottom: number }[] =
    []
  const plans: GraphCaptionPlan[] = []
  for (const { node, alpha, rank } of candidates) {
    if (plans.length >= GRAPH_CAPTION_MAX_COUNT) break
    const text = rank === 2 ? node.caption : truncateGraphCaption(node.caption)
    const width = measure(text)
    const centerX = (node.x ?? 0) * scale
    const top =
      (node.y ?? 0) * scale +
      graphNodeDrawRadius(node.radius, scale) * scale +
      GRAPH_CAPTION_OFFSET_PX
    const box = {
      left: centerX - width / 2 - GRAPH_CAPTION_GAP_PX,
      right: centerX + width / 2 + GRAPH_CAPTION_GAP_PX,
      top,
      bottom: top + GRAPH_CAPTION_LINE_PX + GRAPH_CAPTION_GAP_PX
    }
    const blocked = boxes.some(
      other =>
        box.left < other.right &&
        box.right > other.left &&
        box.top < other.bottom &&
        box.bottom > other.top
    )
    if (blocked && rank !== 2) continue
    boxes.push(box)
    plans.push({ node, text, width, alpha })
  }
  return plans
}

export function graphNodeDimmed(
  id: string,
  hovered: string | null,
  neighbors: ReadonlyMap<string, ReadonlySet<string>>
): boolean {
  return hovered !== null && id !== hovered && !neighbors.get(hovered)?.has(id)
}

// Hold known nodes in place while the simulation places the new ones.
export function pinAnchoredNodes(
  nodes: Iterable<GraphSimNode>,
  anchored: ReadonlySet<string>
) {
  for (const node of nodes) {
    if (
      anchored.has(node.id) &&
      Number.isFinite(node.x) &&
      Number.isFinite(node.y)
    ) {
      node.fx = node.x!
      node.fy = node.y!
    }
  }
}

export function unpinNodes(nodes: Iterable<GraphSimNode>) {
  for (const node of nodes) {
    delete node.fx
    delete node.fy
  }
}

// Only the neighbors of the dragged node move with it; other nodes stay pinned.
export function pinForDrag(
  nodes: Iterable<GraphSimNode>,
  dragged: string,
  neighbors: ReadonlyMap<string, ReadonlySet<string>>
) {
  for (const other of nodes) {
    if (other.id === dragged) continue
    if (neighbors.get(dragged)?.has(other.id)) {
      delete other.fx
      delete other.fy
    } else if (Number.isFinite(other.x) && Number.isFinite(other.y)) {
      other.fx = other.x!
      other.fy = other.y!
    }
  }
}
