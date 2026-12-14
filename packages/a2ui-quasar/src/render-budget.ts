import { getValue } from '@a2ui/web_core/reactivity'
import { isComponentNode, type ComponentNode } from '@a2ui/web_core/resolution'
// Bound rendered instances, including repeated nested lists.
export const MAX_RENDERED_NODES = 200
export function collectRenderBudget(root: ComponentNode | undefined) {
  const allowed = new Set<string>()
  let exceeded = false
  function visit(value: unknown) {
    if (isComponentNode(value)) {
      if (allowed.has(value.id)) return
      if (allowed.size >= MAX_RENDERED_NODES) {
        exceeded = true
        return
      }
      allowed.add(value.id)
      visit(getValue(value.props))
    } else if (Array.isArray(value)) {
      for (const child of value) {
        visit(child)
        if (exceeded) break
      }
    } else if (value && typeof value === 'object') {
      for (const child of Object.values(value)) {
        visit(child)
        if (exceeded) break
      }
    }
  }
  visit(root)
  return { allowed, exceeded }
}
