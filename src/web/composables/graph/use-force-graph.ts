import { markRaw, onBeforeUnmount, watch, type Ref } from 'vue'
import ForceGraph, { type LinkObject } from 'force-graph'
import { forceCollide } from 'd3-force-3d'
import {
  GRAPH_ALPHA_DECAY,
  GRAPH_ALPHA_MIN,
  GRAPH_CAPTION_FONT,
  GRAPH_CAPTION_FONT_SAMPLE,
  GRAPH_COLLIDE_GAP,
  GRAPH_FIT_MS,
  GRAPH_FIT_PADDING_PX,
  GRAPH_UPDATE_ALPHA_DECAY,
  GRAPH_ZOOM_MAX,
  GRAPH_ZOOM_MIN,
  GRAPH_ZOOM_MS,
  GRAPH_ZOOM_RESET,
  GRAPH_ZOOM_STEP
} from '@/constants/graph'
import { useGraphColors } from '@/composables/graph/use-graph-colors'
import {
  clampGraphZoom,
  graphNodeDimmed,
  graphNodePointerRadius,
  mergeGraphNodes,
  pinAnchoredNodes,
  pinForDrag,
  unpinNodes
} from '@/utils/graph-layout'
import { paintGraphCaptions, paintGraphNode } from '@/utils/graph-paint'
import type {
  GraphCamera,
  GraphLayout,
  GraphLink,
  GraphNode,
  GraphSimNode
} from '@/types/graph'

export interface ForceGraphProps {
  nodes: readonly GraphNode[]
  links: readonly GraphLink[]
  neighbors: Map<string, Set<string>>
  layout: GraphLayout | null
}

export interface ForceGraphEvents {
  select: (id: string) => void
  layout: (layout: GraphLayout) => void
  zoom: (scale: number) => void
}

function endpoint(value: LinkObject<GraphSimNode>['source']): string {
  return typeof value === 'object' ? value.id : String(value)
}

export function useForceGraph(
  root: Readonly<Ref<HTMLElement | null>>,
  host: Readonly<Ref<HTMLElement | null>>,
  props: ForceGraphProps,
  events: ForceGraphEvents
) {
  let graph: ForceGraph<GraphSimNode> | null = null
  let simNodes = markRaw(new Map<string, GraphSimNode>())
  let hovered: string | null = null
  let camera: GraphCamera = { k: 1, x: 0, y: 0 }
  let pendingCamera: GraphCamera | null = null
  // Target of a running zoom animation; clicks in a series build on it, not on the mid-animation scale.
  let zoomTarget: { scale: number; until: number } | null = null
  let disposed = false
  let updating = false
  const widths = new Map<string, number>()
  const { colors, read: readColors } = useGraphColors(
    root,
    () => props.nodes.map(node => node.colorToken),
    () => graph?.nodeCanvasObject(paintNode)
  )

  function paintNode(
    node: GraphSimNode,
    ctx: CanvasRenderingContext2D,
    scale: number
  ) {
    paintGraphNode(
      ctx,
      node,
      graphNodeDimmed(node.id, hovered, props.neighbors),
      colors.get(node.colorToken) || '#808080',
      scale
    )
  }
  function paintCaptions(ctx: CanvasRenderingContext2D, scale: number) {
    if (!graph) return
    const topLeft = graph.screen2GraphCoords(0, 0)
    const bottomRight = graph.screen2GraphCoords(graph.width(), graph.height())
    paintGraphCaptions(
      ctx,
      scale,
      simNodes.values(),
      hovered,
      props.neighbors,
      {
        minX: topLeft.x,
        maxX: bottomRight.x,
        minY: topLeft.y,
        maxY: bottomRight.y
      },
      colors,
      widths
    )
  }
  function capture(): GraphLayout {
    const positions = new Map<string, { x: number; y: number }>()
    for (const [id, node] of simNodes) {
      if (Number.isFinite(node.x) && Number.isFinite(node.y)) {
        positions.set(id, { x: node.x!, y: node.y! })
      }
    }
    return { positions, camera: { ...camera } }
  }
  function updateData() {
    if (!graph) return
    pendingCamera = simNodes.size
      ? { ...camera }
      : (props.layout?.camera ?? null)
    updating = simNodes.size > 0 || props.layout !== null
    const anchored = new Set([
      ...simNodes.keys(),
      ...(props.layout?.positions.keys() ?? [])
    ])
    simNodes = markRaw(
      mergeGraphNodes(simNodes, props.nodes, props.neighbors, props.layout)
    )
    if (updating) pinAnchoredNodes(simNodes.values(), anchored)
    if (hovered && !simNodes.has(hovered)) hovered = null
    widths.clear()
    readColors()
    // Empty data synchronously releases the pointer color registry before links are replaced.
    graph.graphData({ nodes: [], links: [] })
    graph
      .d3AlphaDecay(updating ? GRAPH_UPDATE_ALPHA_DECAY : GRAPH_ALPHA_DECAY)
      .graphData({
        nodes: [...simNodes.values()],
        links: props.links.map(link => ({ ...link }))
      })
  }
  function create(
    size: { width: number; height: number },
    element: HTMLElement
  ) {
    graph = markRaw(new ForceGraph<GraphSimNode>(element))
    graph
      .width(size.width)
      .height(size.height)
      .nodeRelSize(1)
      .nodeVal(node => node.radius ** 2)
      .nodeLabel(() => '')
      .linkLabel(() => '')
      .nodeCanvasObject(paintNode)
      .minZoom(GRAPH_ZOOM_MIN)
      .maxZoom(GRAPH_ZOOM_MAX)
      .nodePointerAreaPaint((node, color, ctx, scale) => {
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(
          node.x ?? 0,
          node.y ?? 0,
          graphNodePointerRadius(node.radius, scale),
          0,
          2 * Math.PI
        )
        ctx.fill()
      })
      .linkDirectionalArrowLength(0)
      .linkWidth(0.6)
      .linkPointerAreaPaint(() => {})
      .linkColor(link => {
        const active =
          !hovered ||
          endpoint(link.source) === hovered ||
          endpoint(link.target) === hovered
        return (
          colors.get(active ? '--app-graph-link' : '--app-graph-dim') ||
          '#808080'
        )
      })
      .onNodeHover(node => {
        hovered = node?.id ?? null
        graph?.nodeCanvasObject(paintNode)
      })
      .onNodeClick(node => {
        if (!disposed) events.select(node.id)
      })
      .onNodeDrag(node => {
        graph?.d3AlphaDecay(GRAPH_UPDATE_ALPHA_DECAY)
        pinForDrag(simNodes.values(), node.id, props.neighbors)
      })
      .onNodeDragEnd(node => {
        delete node.fx
        delete node.fy
      })
      .onZoom(value => {
        camera = { ...value }
        if (!disposed) events.zoom(value.k)
      })
      .d3AlphaMin(GRAPH_ALPHA_MIN)
      .warmupTicks(0)
      .cooldownTime(Infinity)
      .onEngineStop(() => {
        if (disposed) return
        unpinNodes(simNodes.values())
        graph?.d3AlphaDecay(GRAPH_ALPHA_DECAY)
      })
      .onRenderFramePost((ctx, scale) => {
        if (disposed) return
        paintCaptions(ctx, scale)
        if (pendingCamera && graph) {
          const restore = pendingCamera
          pendingCamera = null
          graph.zoom(restore.k).centerAt(restore.x, restore.y)
        }
      })
    graph.d3Force(
      'collide',
      forceCollide<GraphSimNode>(node => node.radius + GRAPH_COLLIDE_GAP)
    )
    // The first frames measure caption widths with the fallback font.
    // Remeasure after the real faces load, or the captions stay off center.
    if (typeof document !== 'undefined' && document.fonts) {
      void document.fonts
        .load(GRAPH_CAPTION_FONT, GRAPH_CAPTION_FONT_SAMPLE)
        .then(() => {
          if (disposed || !graph) return undefined
          widths.clear()
          graph.nodeCanvasObject(paintNode)
          return undefined
        })
        .catch(() => undefined)
    }
    updateData()
  }
  function resize(size: { width: number; height: number }) {
    if (disposed || !host.value || size.width <= 0 || size.height <= 0) return
    if (graph) {
      graph.width(size.width).height(size.height)
    } else {
      create(size, host.value)
    }
  }
  function fit() {
    pendingCamera = null
    zoomTarget = null
    graph?.zoomToFit(GRAPH_FIT_MS, GRAPH_FIT_PADDING_PX)
  }
  function zoomTo(scale: number) {
    if (!graph) return
    const target = clampGraphZoom(scale)
    pendingCamera = null
    zoomTarget = { scale: target, until: performance.now() + GRAPH_ZOOM_MS }
    graph.zoom(target, GRAPH_ZOOM_MS)
  }
  function zoomBase(): number {
    return zoomTarget && performance.now() < zoomTarget.until
      ? zoomTarget.scale
      : (graph?.zoom() ?? GRAPH_ZOOM_RESET)
  }
  const zoomIn = () => zoomTo(zoomBase() * GRAPH_ZOOM_STEP)
  const zoomOut = () => zoomTo(zoomBase() / GRAPH_ZOOM_STEP)
  const zoomReset = () => zoomTo(GRAPH_ZOOM_RESET)
  watch(() => [props.nodes, props.links, props.neighbors], updateData)
  onBeforeUnmount(() => {
    // An instance that never got a size has no layout; an empty one would erase the saved layout.
    if (graph && simNodes.size) events.layout(capture())
    disposed = true
    // force-graph exposes its teardown only under this library-defined name.
    // oxlint-disable-next-line no-underscore-dangle
    graph?._destructor()
    host.value?.replaceChildren()
    graph = null
    simNodes.clear()
    widths.clear()
  })
  return { resize, fit, zoomIn, zoomOut, zoomReset }
}
