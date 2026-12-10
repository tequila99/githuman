import { onBeforeUnmount, watch, type Ref } from 'vue'
import { Dark } from 'quasar'

// Tokens that every graph needs besides the node colors.
const FIXED_TOKENS = [
  '--app-graph-link',
  '--app-graph-caption',
  '--app-graph-halo',
  '--app-graph-dim'
]

/**
 * Canvas cannot read CSS variables, so the tokens are copied from the root
 * element. The copy refreshes when the theme changes.
 */
export function useGraphColors(
  root: Readonly<Ref<HTMLElement | null>>,
  nodeTokens: () => Iterable<string>,
  onChange: () => void
) {
  const colors = new Map<string, string>()
  function read() {
    if (!root.value) return
    const style = getComputedStyle(root.value)
    colors.clear()
    for (const token of new Set([...nodeTokens(), ...FIXED_TOKENS])) {
      colors.set(token, style.getPropertyValue(token).trim())
    }
    onChange()
  }
  watch(() => Dark.isActive, read, { flush: 'post' })
  onBeforeUnmount(() => colors.clear())
  return { colors, read }
}
