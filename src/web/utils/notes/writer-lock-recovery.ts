import { ApiRequestError } from '@/api/client'
import type { NotesWriterLock } from '../../../shared/notes/types.ts'

type ConfirmRecovery = (
  lock: NotesWriterLock,
  recover: () => Promise<void>
) => Promise<boolean>

/**
 * `accepted` — the lock is recovered; `declined` — the user cancelled.
 * `skipped` — no prompt was shown; `stale` — the lock could not be inspected.
 */
type Outcome = 'accepted' | 'declined' | 'skipped' | 'stale'

interface PendingRecovery {
  interactive: boolean
  outcome: Promise<Outcome>
}

export function createNotesWriterRecovery() {
  let confirm: ConfirmRecovery | null = null
  let pending: PendingRecovery | null = null
  let declinedVersion: string | null = null

  function allowConfirmation() {
    declinedVersion = null
  }

  function onConfirmation(handler: ConfirmRecovery) {
    confirm = handler
    return () => {
      if (confirm === handler) confirm = null
    }
  }

  function start(
    handler: ConfirmRecovery,
    inspect: () => Promise<NotesWriterLock>,
    recover: (lock: NotesWriterLock) => Promise<void>,
    interactive: boolean
  ): PendingRecovery {
    const outcome = (async (): Promise<Outcome> => {
      let lock
      try {
        lock = await inspect()
      } catch {
        // The lock changed after the error, so the operation shows the current state.
        return 'stale'
      }
      // Unmounting the dialog must not leave requests waiting for confirmation.
      if (confirm !== handler) return 'skipped'
      if (!interactive && declinedVersion === lock.version) return 'skipped'
      const accepted = await handler(lock, () => recover(lock))
      declinedVersion = accepted ? null : lock.version
      return accepted ? 'accepted' : 'declined'
    })().finally(() => {
      if (pending?.outcome === outcome) pending = null
    })
    return { interactive, outcome }
  }

  async function settle(
    inspect: () => Promise<NotesWriterLock>,
    recover: (lock: NotesWriterLock) => Promise<void>,
    interactive: boolean
  ): Promise<Outcome> {
    for (;;) {
      const current = pending
      if (!current) break
      const outcome = await current.outcome
      // A background check can skip the prompt that an explicit action needs.
      if (outcome !== 'skipped' || current.interactive || !interactive) {
        return outcome
      }
    }
    if (!confirm) return 'skipped'
    pending = start(confirm, inspect, recover, interactive)
    return pending.outcome
  }

  async function run<T>(
    action: () => Promise<T>,
    inspect: () => Promise<NotesWriterLock>,
    recover: (lock: NotesWriterLock) => Promise<void>,
    interactive = true
  ): Promise<T> {
    try {
      return await action()
    } catch (error) {
      if (
        !(error instanceof ApiRequestError) ||
        error.code !== 'GHT_NOTES_EMPTY_WRITER_LOCK' ||
        !confirm
      ) {
        throw error
      }
      const outcome = await settle(inspect, recover, interactive)
      if (outcome === 'declined' || outcome === 'skipped') throw error
      // The original operation is retried once, without another recovery prompt.
      return action()
    }
  }

  return { onConfirmation, allowConfirmation, run }
}

// All notes requests share one confirmation dialog and one recovery request.
export const notesWriterRecovery = createNotesWriterRecovery()
