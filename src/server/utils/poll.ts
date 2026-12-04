export interface PollHandle {
  close: () => void
}

/**
 * Repeats an async check without overlapping runs.
 * The next run starts after the previous one ends, so a slow check never piles up.
 * The timer does not keep the process alive.
 */
export function startPolling(
  run: () => Promise<void>,
  intervalMs: number
): PollHandle {
  let timer: ReturnType<typeof setTimeout> | undefined
  let closed = false
  async function tick(): Promise<void> {
    try {
      await run()
    } catch {
      // The caller reports its own errors. A rejection must not stop the poll.
    } finally {
      if (!closed) timer = setTimeout(tick, intervalMs).unref()
    }
  }
  void tick()
  return {
    close() {
      closed = true
      clearTimeout(timer)
    }
  }
}
