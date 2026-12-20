import {
  GRAPH_CAPTION_FONT,
  GRAPH_CAPTION_HALO_PX,
  GRAPH_CAPTION_LETTER_SPACING,
  GRAPH_CAPTION_OFFSET_PX,
  GRAPH_DIM_ALPHA
} from '@/constants/graph'
import {
  graphNodeDrawRadius,
  planGraphCaptions,
  type GraphCaptionBounds
} from '@/utils/graph-layout'
import type { GraphSimNode } from '@/types/graph'

export function paintGraphNode(
  ctx: CanvasRenderingContext2D,
  node: GraphSimNode,
  dimmed: boolean,
  color: string,
  scale: number
) {
  ctx.globalAlpha = dimmed ? GRAPH_DIM_ALPHA : 1
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(
    node.x ?? 0,
    node.y ?? 0,
    graphNodeDrawRadius(node.radius, scale),
    0,
    2 * Math.PI
  )
  ctx.fill()
  ctx.globalAlpha = 1
}

export function paintGraphCaptions(
  ctx: CanvasRenderingContext2D,
  scale: number,
  nodes: Iterable<GraphSimNode>,
  hovered: string | null,
  neighbors: ReadonlyMap<string, ReadonlySet<string>>,
  bounds: GraphCaptionBounds,
  colors: ReadonlyMap<string, string>,
  widths: Map<string, number>
) {
  ctx.font = GRAPH_CAPTION_FONT
  // Set the spacing before measureText, so the cached widths include it.
  ctx.letterSpacing = GRAPH_CAPTION_LETTER_SPACING
  const plans = planGraphCaptions(
    nodes,
    scale,
    hovered,
    neighbors,
    bounds,
    text => {
      let width = widths.get(text)
      if (width === undefined) {
        width = ctx.measureText(text).width
        widths.set(text, width)
      }
      return width
    }
  )
  const fill = colors.get('--app-graph-caption') || '#808080'
  const halo = colors.get('--app-graph-halo') || 'transparent'
  ctx.save()
  ctx.textBaseline = 'top'
  ctx.lineJoin = 'round'
  ctx.lineWidth = GRAPH_CAPTION_HALO_PX * 2
  for (const { node, text, width, alpha } of plans) {
    ctx.save()
    ctx.translate(
      node.x ?? 0,
      (node.y ?? 0) +
        graphNodeDrawRadius(node.radius, scale) +
        GRAPH_CAPTION_OFFSET_PX / scale
    )
    ctx.scale(1 / scale, 1 / scale)
    ctx.globalAlpha = alpha
    ctx.strokeStyle = halo
    ctx.strokeText(text, -width / 2, 0)
    ctx.fillStyle = fill
    ctx.fillText(text, -width / 2, 0)
    ctx.restore()
  }
  ctx.restore()
}
