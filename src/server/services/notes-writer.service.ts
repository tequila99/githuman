import {
  open,
  readFile,
  unlink,
  mkdir,
  realpath,
  lstat,
  link
} from 'node:fs/promises'
import type { BigIntStats } from 'node:fs'
import { join } from 'node:path'
import { hostname } from 'node:os'
import { randomUUID } from 'node:crypto'
import { isRecord } from '../../shared/utils/guards.ts'
import { NotesWriterLockError } from '../errors/notes.ts'
import { sha256Hex } from '../utils/hash.ts'
import { BadRequestError } from '../errors/http.ts'
import { errorMessage } from '../../shared/utils/error-message.ts'
import { isSystemError } from '../utils/system-error.ts'

// Same-process instances must also honor the filesystem writer lock.
const OWNERS = new Set<string>()
// A new writer needs time to publish its ownership data.
const EMPTY_LOCK_GRACE_MS = 5000
// This hard link lets only one process at a time recover an empty lock.
const RECOVERY_LINK_NAME = '.githuman-writer.lock.recovery'

function lockChanged() {
  return new BadRequestError(
    'Notes writer lock changed. Recovery was cancelled.'
  )
}

// A hard link changes ctime, so ctime is not part of this comparison.
function sameEmptyFile(a: BigIntStats, b: BigIntStats) {
  return (
    a.isFile() &&
    a.size === 0n &&
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.mtimeNs === b.mtimeNs &&
    a.birthtimeNs === b.birthtimeNs
  )
}

async function lstatIfExists(path: string) {
  try {
    return await lstat(path, { bigint: true })
  } catch (error) {
    if (isSystemError(error, 'ENOENT')) return null
    throw error
  }
}

async function readOwner(path: string) {
  if ((await lstat(path)).isSymbolicLink()) {
    throw new BadRequestError('Notes writer lock cannot be a symbolic link.')
  }
  const text = await readFile(path, 'utf8')
  const value: unknown = JSON.parse(text)
  if (
    !isRecord(value) ||
    typeof value.pid !== 'number' ||
    typeof value.host !== 'string' ||
    typeof value.token !== 'string'
  ) {
    throw new BadRequestError(
      'Invalid notes writer lock. Verify its owner before removing it.'
    )
  }
  return { pid: value.pid, host: value.host, token: value.token, text }
}

export class NotesWriter {
  private root: string | null = null
  private readonly token = randomUUID()
  private readonly configuredRoot: string
  constructor(configuredRoot: string) {
    this.configuredRoot = configuredRoot
  }
  async acquire(create = false) {
    if (this.root) return this.assertOwner()
    if (create) await mkdir(this.configuredRoot, { recursive: true })
    let root
    try {
      root = await realpath(this.configuredRoot)
    } catch (error) {
      if (isSystemError(error, 'ENOENT')) return
      throw error
    }
    if (OWNERS.has(root)) {
      throw new BadRequestError(
        'This notes storage already has an active writer.'
      )
    }
    const path = join(root, '.githuman-writer.lock')
    const data = JSON.stringify({
      pid: process.pid,
      host: hostname(),
      token: this.token
    })
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const file = await open(path, 'wx', 0o600)
        try {
          await file.writeFile(data)
          await file.sync()
        } finally {
          await file.close()
        }
        this.root = root
        OWNERS.add(root)
        return
      } catch (error) {
        if (!isSystemError(error, 'EEXIST')) throw error
        const empty = await lstat(path).catch(statError => {
          if (isSystemError(statError, 'ENOENT')) return null
          throw statError
        })
        // Another process removed the lock after the EEXIST error. Try again.
        if (!empty) continue
        if (empty.isFile() && empty.size === 0) {
          if (Date.now() - empty.mtimeMs < EMPTY_LOCK_GRACE_MS) {
            throw new BadRequestError(
              'Notes writer lock is empty and may still be initializing. Retry shortly.'
            )
          }
          throw new NotesWriterLockError()
        }
        const owner = await readOwner(path)
        const old = owner.text
        if (
          owner.host !== hostname() ||
          !Number.isSafeInteger(owner.pid) ||
          owner.pid <= 0
        ) {
          throw new BadRequestError(
            'Notes writer lock belongs to another host or has invalid ownership.'
          )
        }
        try {
          process.kill(owner.pid, 0)
        } catch (killError) {
          if (isSystemError(killError, 'ESRCH')) {
            if ((await readFile(path, 'utf8')) === old) await unlink(path)
            continue
          }
          throw killError
        }
        throw new BadRequestError(
          'This notes storage already has an active writer.'
        )
      }
    }
    throw new BadRequestError('Could not acquire the notes writer lock.')
  }
  async previewEmptyLock() {
    const { path, version } = await this.inspectEmptyLock()
    return { path, version }
  }
  private async inspectEmptyLock() {
    const root = await realpath(this.configuredRoot)
    if (OWNERS.has(root)) {
      throw new BadRequestError(
        'This notes storage already has an active writer.'
      )
    }
    const path = join(root, '.githuman-writer.lock')
    const stat = await lstat(path, { bigint: true })
    if (!stat.isFile() || stat.size !== 0n) {
      throw new BadRequestError(
        'Notes writer lock is no longer an empty regular file.'
      )
    }
    if (Date.now() - Number(stat.mtimeMs) < EMPTY_LOCK_GRACE_MS) {
      throw new BadRequestError(
        'Notes writer lock may still be initializing. Retry shortly.'
      )
    }
    return {
      root,
      path,
      stat,
      version: sha256Hex(
        JSON.stringify([
          path,
          stat.dev.toString(),
          stat.ino.toString(),
          stat.mtimeNs.toString(),
          stat.ctimeNs.toString(),
          stat.birthtimeNs.toString()
        ])
      )
    }
  }
  /**
   * The identity queue serializes recovery only inside one process.
   * Two servers can share one notes root.
   * link() never replaces a file, so one process holds the recovery link.
   * The link stays until the new lock is acquired.
   * A late process links the new lock, sees another inode and does not remove it.
   */
  async recoverEmptyLock(version: string) {
    const preview = await this.inspectEmptyLock()
    if (preview.version !== version) throw lockChanged()
    const reservation = join(preview.root, RECOVERY_LINK_NAME)
    try {
      await link(preview.path, reservation)
    } catch (error) {
      if (isSystemError(error, 'ENOENT')) throw lockChanged()
      if (
        isSystemError(error, 'EPERM') ||
        isSystemError(error, 'ENOTSUP') ||
        isSystemError(error, 'EXDEV')
      ) {
        throw new BadRequestError(
          `The notes storage does not support hard links. Remove ${preview.path} manually.`
        )
      }
      if (isSystemError(error, 'EEXIST')) {
        throw new BadRequestError(
          `Another recovery of the notes writer lock is in progress. Retry shortly. If no application is running, remove ${reservation}.`
        )
      }
      throw error
    }
    try {
      const held = await lstatIfExists(reservation)
      const current = await lstatIfExists(preview.path)
      if (
        !held ||
        !current ||
        !sameEmptyFile(held, preview.stat) ||
        !sameEmptyFile(current, preview.stat)
      ) {
        throw lockChanged()
      }
      await unlink(preview.path)
      process.emitWarning(
        `Removed an empty notes writer lock at ${preview.path} after user confirmation.`,
        { code: 'GITHUMAN_EMPTY_NOTES_WRITER_LOCK' }
      )
      await this.acquire()
    } finally {
      // The recovery link is a second name of the old file, not the new lock.
      // A cleanup error must not hide the main error.
      await unlink(reservation).catch(error => {
        if (isSystemError(error, 'ENOENT')) return
        process.emitWarning(
          `Cannot remove the recovery link ${reservation}: ${errorMessage(error)}`,
          { code: 'GITHUMAN_NOTES_RECOVERY_LINK_CLEANUP' }
        )
      })
    }
  }
  async assertOwner() {
    if (!this.root) throw new BadRequestError('Notes writer is not active.')
    const data = await readOwner(join(this.root, '.githuman-writer.lock'))
    if (data.token !== this.token) {
      throw new BadRequestError('Notes writer ownership changed.')
    }
  }
  async close() {
    if (!this.root) return
    try {
      await this.assertOwner()
      await unlink(join(this.root, '.githuman-writer.lock'))
    } catch (error) {
      if (!isSystemError(error, 'ENOENT')) throw error
    }
    OWNERS.delete(this.root)
    this.root = null
  }
}
