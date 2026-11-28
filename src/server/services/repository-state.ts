import type { RepositoryReason } from '../../shared/app/types.ts'

type Listener = () => void

/**
 * Mode of the server: with a Git repository (mode 1) or without (mode 2).
 * Only a found repository changes it, and it never goes back (ADR 0138).
 */
export class RepositoryState {
  private current: RepositoryReason | null
  private readonly listeners = new Set<Listener>()

  constructor(reason: RepositoryReason | null = null) {
    this.current = reason
  }

  get isRepository(): boolean {
    return this.current === null
  }

  get reason(): RepositoryReason | null {
    return this.current
  }

  /** Switches to mode 1 and tells the listeners. */
  markAvailable(): void {
    if (this.current === null) {
      return
    }
    this.current = null
    for (const listener of this.listeners) {
      listener()
    }
  }

  /** Updates the reason while the server stays in mode 2. */
  setReason(reason: RepositoryReason): void {
    if (this.current !== null) {
      this.current = reason
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
