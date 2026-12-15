import { computed, shallowRef, watch } from 'vue'
import type { MediaSource } from '../media-policy.ts'
export function useMediaConsent(
  getUrl: () => unknown,
  classify: (value: unknown) => MediaSource | null,
  getAllowExternal: () => boolean | undefined
) {
  const consent = shallowRef(false)
  // Consent applies to one source; a new URL asks again before it loads.
  watch(
    getUrl,
    () => {
      consent.value = false
    },
    { flush: 'sync' }
  )
  const source = computed(() => classify(getUrl()))
  const shown = computed(() => {
    const value = source.value
    if (!value) return null
    return value.kind === 'inline' || getAllowExternal() || consent.value
      ? value
      : null
  })
  // Only an external source can stay hidden behind the consent step.
  const blockedDomain = computed(() =>
    source.value?.kind === 'external' && !shown.value ? source.value.domain : ''
  )
  function allow() {
    consent.value = true
  }
  return { shown, blockedDomain, allow }
}
