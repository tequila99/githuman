import { link, lstat, mkdir, open, readFile, unlink } from 'node:fs/promises'
import type { Stats } from 'node:fs'
import { hostname } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isRecord } from '../../shared/utils/guards.ts'
import { isSystemError } from './system-error.ts'
import { processExists, processRestarted, processStartTime } from './process.ts'

// One process must not hold the same root twice through two services.
const HELD = new Set<string>()
// A new owner writes its data right after it creates the file.
const EMPTY_LOCK_GRACE_MS = 5000
// Stale cleanup reserves the lock file under this name.
const STALE_LINK_SUFFIX = '.stale'
// Give the owner and a concurrent cleaner a chance to finish.
const ACQUIRE_ATTEMPTS = 3
const LOCK_MODE = 0o600

export interface RootLockOwner {
  pid: number
  host: string
  /** Process start time. Null when the platform does not expose it. */
  started: string | null
  nonce: string
}

export type RootLockResult =
  | { ok: true }
  | { ok: false; reason: string; owner: RootLockOwner | null }

function failure(
  reason: string,
  owner: RootLockOwner | null = null
): RootLockResult {
  return { ok: false, reason, owner }
}

function parseOwner(text: string): RootLockOwner | null {
  try {
    const value: unknown = JSON.parse(text)
    if (
      !isRecord(value) ||
      !Number.isSafeInteger(value.pid) ||
      Number(value.pid) <= 0 ||
      typeof value.host !== 'string' ||
      (value.started !== null && typeof value.started !== 'string') ||
      typeof value.nonce !== 'string'
    ) {
      return null
    }
    return {
      pid: Number(value.pid),
      host: value.host,
      started: value.started,
      nonce: value.nonce
    }
  } catch {
    return null
  }
}

/** True when the owner process surely no longer runs. */
function isStale(owner: RootLockOwner): boolean {
  return !processExists(owner.pid) || processRestarted(owner.pid, owner.started)
}

/** lstat that treats a missing path as null. */
async function statOrNull(path: string): Promise<Stats | null> {
  try {
    return await lstat(path)
  } catch (error) {
    if (isSystemError(error, 'ENOENT')) return null
    throw error
  }
}

function sameFile(a: Stats, b: Stats): boolean {
  return a.ino === b.ino && a.dev === b.dev
}

/**
 * Exclusive owner of a directory across processes (ADR 0150).
 * The owner is PID, process start time and a random nonce: a PID alone can be reused.
 * Doubtful states refuse the lock and give a diagnostic.
 */
export class RootLock {
  private readonly dir: string
  private readonly path: string
  private readonly owner: RootLockOwner
  private readonly data: string
  private held = false
  constructor(dir: string, fileName: string) {
    this.dir = resolve(dir)
    this.path = join(this.dir, fileName)
    this.owner = {
      pid: process.pid,
      host: hostname(),
      started: processStartTime(process.pid),
      nonce: randomUUID()
    }
    this.data = JSON.stringify(this.owner)
  }
  get isHeld(): boolean {
    return this.held
  }
  async acquire(): Promise<RootLockResult> {
    if (this.held) return { ok: true }
    if (HELD.has(this.path)) {
      return failure('Another service in this process owns the wiki root.')
    }
    await mkdir(this.dir, { recursive: true })
    for (let attempt = 0; attempt < ACQUIRE_ATTEMPTS; attempt++) {
      if (await this.create()) {
        this.held = true
        HELD.add(this.path)
        return { ok: true }
      }
      const result = await this.inspect()
      if (result !== 'retry') return result
    }
    return failure('The wiki root lock changes too often. Retry later.')
  }
  /** Creates the lock file; false when another process already owns the path. */
  private async create(): Promise<boolean> {
    let file
    try {
      file = await open(this.path, 'wx', LOCK_MODE)
    } catch (error) {
      if (isSystemError(error, 'EEXIST')) return false
      throw error
    }
    try {
      await file.writeFile(this.data)
      await file.sync()
    } finally {
      await file.close()
    }
    return true
  }
  private async inspect(): Promise<RootLockResult | 'retry'> {
    const stat = await statOrNull(this.path)
    if (!stat) return 'retry'
    if (!stat.isFile()) {
      return failure(
        `The wiki root lock ${this.path} is not a regular file. Remove it manually.`
      )
    }
    const text = await readFile(this.path, 'utf8').catch(() => null)
    if (text === null) return 'retry'
    const owner = parseOwner(text)
    if (!owner) {
      if (text === '' && Date.now() - stat.mtimeMs < EMPTY_LOCK_GRACE_MS) {
        return failure('The wiki root lock is being created. Retry shortly.')
      }
      return failure(
        `The wiki root lock ${this.path} is unreadable. Make sure no other GitHuman process uses this root, then remove the file.`
      )
    }
    if (owner.host !== this.owner.host) {
      return failure(`The wiki root is locked by host ${owner.host}.`, owner)
    }
    if (!isStale(owner)) {
      return failure(
        `Another GitHuman process (PID ${owner.pid}) uses this wiki root.`,
        owner
      )
    }
    return this.removeStale(text)
  }
  /**
   * link() never replaces a file, so only one process reserves the stale lock.
   * The holder compares the reserved content with the stale owner before unlink.
   * A late process links the new lock, sees another owner and does not remove it.
   */
  private async removeStale(stale: string): Promise<RootLockResult | 'retry'> {
    const reservation = this.path + STALE_LINK_SUFFIX
    try {
      await link(this.path, reservation)
    } catch (error) {
      if (isSystemError(error, 'ENOENT')) return 'retry'
      if (isSystemError(error, 'EEXIST')) {
        return failure(
          `Another process cleans the stale wiki root lock. Retry shortly. If no GitHuman process runs, remove ${reservation}.`
        )
      }
      return failure(
        `Cannot verify the stale wiki root lock ${this.path}. Remove it manually.`
      )
    }
    try {
      const [held, reserved, current] = await Promise.all([
        readFile(reservation, 'utf8'),
        lstat(reservation),
        lstat(this.path).catch(() => null)
      ])
      if (held === stale && current && sameFile(current, reserved)) {
        await unlink(this.path)
      }
      return 'retry'
    } finally {
      await unlink(reservation).catch(() => undefined)
    }
  }
  /** Removes the lock only when the nonce in the file is still ours. */
  async release(): Promise<void> {
    if (!this.held) return
    this.held = false
    HELD.delete(this.path)
    let text: string
    try {
      text = await readFile(this.path, 'utf8')
    } catch (error) {
      if (isSystemError(error, 'ENOENT')) return
      throw error
    }
    if (parseOwner(text)?.nonce === this.owner.nonce) {
      await unlink(this.path)
    }
  }
}
