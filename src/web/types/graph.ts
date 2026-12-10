export interface GraphNode {
  id: string
  caption: string
  radius: number
  colorToken: string
}
export interface GraphLink {
  source: string
  target: string
}
export interface GraphPosition {
  x: number
  y: number
}
export interface GraphCamera extends GraphPosition {
  k: number
}
export interface GraphLayout {
  positions: Map<string, GraphPosition>
  camera: GraphCamera
}
export interface GraphSimNode extends GraphNode {
  x?: number
  y?: number
  vx?: number
  vy?: number
  fx?: number
  fy?: number
}
export interface GraphCanvasHandle {
  fit(): void
}
