export interface EventBatch<K> {
  /** Reports one event. The first one of a quiet period runs `flush` at once. */
  add: (key: K) => void
  /** Stops the timer and drops the keys that wait. */
  dispose: () => void
}

/**
 * Limits how often events start work, and keeps every key.
 * An event in a quiet period flushes at once and opens a window. Keys that
 * arrive in the window wait; the window end flushes them in one call and opens
 * the next window. A steady stream therefore gives at most one flush per window.
 * Quasar `throttle` and `debounce` keep only the last arguments, so they would
 * lose the keys of the other events.
 */
export function createEventBatch<K>(
  flush: (keys: K[]) => void,
  windowMs: number
): EventBatch<K> {
  const waiting = new Set<K>()
  let timer: ReturnType<typeof setTimeout> | undefined

  function openWindow(): void {
    timer = setTimeout(() => {
      timer = undefined
      if (waiting.size === 0) {
        return
      }
      const keys = [...waiting]
      waiting.clear()
      openWindow()
      flush(keys)
    }, windowMs)
  }

  return {
    add(key) {
      if (timer === undefined) {
        openWindow()
        flush([key])
        return
      }
      waiting.add(key)
    },
    dispose() {
      clearTimeout(timer)
      timer = undefined
      waiting.clear()
    }
  }
}
