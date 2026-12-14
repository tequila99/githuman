import { onScopeDispose, shallowRef, watch } from 'vue'
import { effect, getValue } from '@a2ui/web_core/reactivity'
import {
  isComponentNode,
  ResolvedBinding,
  WritableBinding,
  type ComponentNode
} from '@a2ui/web_core/resolution'
export function useNodeBindings(getNode: () => ComponentNode) {
  const values = shallowRef<Record<string, unknown>>({})
  let stop: (() => void) | undefined
  watch(
    getNode,
    node => {
      stop?.()
      stop = effect(() => {
        values.value = getValue(node.props)
      })
    },
    { immediate: true }
  )
  onScopeDispose(() => stop?.())
  function value(name: string): any {
    const v = values.value[name]
    return v instanceof ResolvedBinding ? v.value : v
  }
  function write(nextValue: unknown) {
    const binding = values.value.value
    if (binding instanceof WritableBinding) binding.set(nextValue)
  }
  function child(name: string) {
    const candidate = value(name)
    return isComponentNode(candidate) ? candidate : undefined
  }
  return { values, value, write, child }
}
export type NodeBindings = ReturnType<typeof useNodeBindings>
