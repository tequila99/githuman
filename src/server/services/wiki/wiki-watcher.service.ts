import type { WikiService } from './wiki.service.ts'
import { startPolling } from '../../utils/poll.ts'
import { errorMessage } from '../../../shared/utils/error-message.ts'

// File metadata finds external edits without reading every page on each poll.
const POLL_INTERVAL_MS = 2000

/**
 * Polls the wikis for external edits, for example from Obsidian.
 * A changed signature rescans that wiki; the rescan also catches missed events.
 */
export function watchWikis(
  service: WikiService,
  onChange: (wikiId: string) => void,
  onError: (error: unknown) => void
) {
  const previous = new Map<string, string>()
  // Report a repeated error, for example a locked root, only once.
  let lastError = ''
  let closed = false
  async function check() {
    try {
      await service.start()
      const ids = service.activeIds()
      const active = new Set(ids)
      for (const id of previous.keys()) {
        if (!active.has(id)) previous.delete(id)
      }
      for (const id of ids) {
        const next = await service.signature(id)
        const old = previous.get(id)
        previous.set(id, next)
        // The first sight of a wiki also rescans: files can arrive before the first signature.
        if (old === next) continue
        if ((await service.reconcile(id)) && !closed) onChange(id)
      }
      lastError = ''
    } catch (error) {
      const message = errorMessage(error)
      if (!closed && message !== lastError) onError(error)
      lastError = message
    }
  }
  const poll = startPolling(check, POLL_INTERVAL_MS)
  return {
    close() {
      closed = true
      poll.close()
    }
  }
}
