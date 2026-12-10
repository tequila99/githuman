import type { WikiGraph } from '../../shared/wiki/types.ts'

// Keep isolated graph nodes visible.
export const GRAPH_RADIUS_BASE = 4
// Grow graph nodes with their in-degree.
export const GRAPH_RADIUS_SCALE = 3
// Keep highly connected graph nodes within a bounded radius.
export const GRAPH_RADIUS_MAX = 32

export interface WikiGraphOptions {
  showIndex: boolean
  showIsolated: boolean
}

export interface WikiGraphDisplayNode {
  slug: string
  title: string
  kind: WikiGraph['nodes'][number]['kind']
  inDegree: number
  radius: number
}

export interface WikiGraphModel {
  nodes: WikiGraphDisplayNode[]
  links: [string, string][]
  neighbors: Map<string, Set<string>>
}

export function buildWikiGraph(
  graph: WikiGraph,
  options: WikiGraphOptions
): WikiGraphModel {
  const nodes = graph.nodes
    .filter(node => options.showIndex || node.kind !== 'index')
    .map(node => ({ ...node, inDegree: 0, radius: GRAPH_RADIUS_BASE }))
  const bySlug = new Map(nodes.map(node => [node.slug, node]))
  const neighbors = new Map(nodes.map(node => [node.slug, new Set<string>()]))
  const links: [string, string][] = []
  const pairs = new Set<string>()
  for (const [sourceIndex, targetIndex] of graph.links) {
    const source = graph.nodes[sourceIndex]!.slug
    const target = graph.nodes[targetIndex]!.slug
    if (!bySlug.has(source) || !bySlug.has(target)) continue
    bySlug.get(target)!.inDegree++
    neighbors.get(source)!.add(target)
    neighbors.get(target)!.add(source)
    const pair: [string, string] =
      source < target ? [source, target] : [target, source]
    const key = JSON.stringify(pair)
    if (pairs.has(key)) continue
    pairs.add(key)
    links.push(pair)
  }
  for (const node of nodes) {
    node.radius = Math.min(
      GRAPH_RADIUS_MAX,
      GRAPH_RADIUS_BASE + GRAPH_RADIUS_SCALE * Math.sqrt(node.inDegree)
    )
  }
  const visible = nodes.filter(
    node => options.showIsolated || neighbors.get(node.slug)!.size > 0
  )
  for (const node of nodes) {
    if (!options.showIsolated && neighbors.get(node.slug)!.size === 0) {
      neighbors.delete(node.slug)
    }
  }
  links.sort((a, b) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0
  )
  return { nodes: visible, links, neighbors }
}
