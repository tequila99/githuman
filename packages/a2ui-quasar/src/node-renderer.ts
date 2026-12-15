import type { ComponentNode } from '@a2ui/web_core/resolution'
import type { A2uiSurfaceController } from './controller.ts'
import type { NodeBindings } from './composables/use-node-bindings.ts'
export interface NodeRendererProps {
  node: ComponentNode
  controller: A2uiSurfaceController
  allowed: ReadonlySet<string>
  bindings: NodeBindings
}
