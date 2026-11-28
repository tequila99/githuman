import { watch, type FSWatcher } from 'node:fs'
import { realpath } from 'node:fs/promises'
import { detectRepository } from '../utils/detect-repository.ts'
import type { RepositoryState } from './repository-state.ts'

// Wait for the burst of events that `git init` writes into `.git`.
const RECHECK_DELAY_MS = 200
// Checks after one event. `.git/HEAD` may appear a moment after the directory.
const RECHECK_ATTEMPTS = 5
// Slow check for the reasons that no file event shows, like a fixed `safe.directory`.
const POLL_MS = 15000

export interface RepositoryMonitorHandle {
  close: () => void
}

async function samePath(a: string, b: string): Promise<boolean> {
  try {
    return (await realpath(a)) === (await realpath(b))
  } catch {
    return false
  }
}

/**
 * Finds a repository that appears while the server runs in mode 2. It watches
 * the root, not the tree, and polls slowly for fixes that make no file event.
 * `onFound` runs once, after the state switched to mode 1.
 */
export function monitorRepository(
  repositoryPath: string,
  state: RepositoryState,
  onFound: () => void
): RepositoryMonitorHandle {
  let closed = false
  let checking = false
  let watcher: FSWatcher | undefined
  let attemptTimer: NodeJS.Timeout | undefined
  const poll = setInterval(() => void check(), POLL_MS)
  poll.unref()

  function stop(): void {
    closed = true
    clearTimeout(attemptTimer)
    clearInterval(poll)
    watcher?.close()
  }

  async function check(): Promise<boolean> {
    if (closed || checking) {
      return false
    }
    checking = true
    try {
      const detection = await detectRepository(repositoryPath)
      if (detection.available) {
        // A repository above the launch directory is not the one we run in.
        if (!(await samePath(detection.toplevel, repositoryPath))) {
          // Git works now, but the launch directory is not the repository root.
          state.setReason('not_repository')
          return false
        }
        if (closed) {
          return false
        }
        stop()
        state.markAvailable()
        onFound()
        return true
      }
      state.setReason(detection.reason)
      return false
    } finally {
      checking = false
    }
  }

  function recheck(attempt: number): void {
    clearTimeout(attemptTimer)
    attemptTimer = setTimeout(() => {
      void check().then(found => {
        if (!found && !closed && attempt + 1 < RECHECK_ATTEMPTS) {
          recheck(attempt + 1)
        }
        return undefined
      })
    }, RECHECK_DELAY_MS)
  }

  try {
    watcher = watch(repositoryPath, { persistent: false }, (_type, name) => {
      if (name === '.git') {
        recheck(0)
      }
    })
    watcher.on('error', () => watcher?.close())
  } catch {
    // The poll still finds the repository.
  }

  return { close: stop }
}
