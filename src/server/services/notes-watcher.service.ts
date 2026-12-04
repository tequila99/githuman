import type { NotesService } from './notes.service.ts'
import { startPolling } from '../utils/poll.ts'
import { errorMessage } from '../../shared/utils/error-message.ts'

// File metadata detects changes without reading every note body on each poll.
const POLL_INTERVAL_MS = 2000

export function watchNotes(service: NotesService, onChange: () => void) {
  let previous = ''
  // Last snapshot error. Publish an event only when this state changes.
  let previousError = ''
  let closed = false
  async function check() {
    try {
      const next = await service.snapshot()
      if (!closed && (previousError || (previous && previous !== next))) {
        onChange()
      }
      previous = next
      previousError = ''
    } catch (error) {
      const message = errorMessage(error)
      if (!closed && message !== previousError) onChange()
      previousError = message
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
