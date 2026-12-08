import {
  constants,
  lstat,
  mkdir,
  open,
  readdir,
  rename,
  rm,
  unlink
} from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { isSystemError } from '../utils/system-error.ts'
import { WikiUnsafePathError } from '../errors/wiki.ts'
import {
  WIKI_PAGE_MAX_BYTES,
  WIKI_RAW_DIR
} from '../../shared/wiki/constants.ts'

// Name prefixes of directories that are not visible wikis.
const STAGING_PREFIX = '.staging-'
const DELETING_PREFIX = '.deleting-'
// Temporary files start with a dot so that the scanner skips them.
const TEMP_PREFIX = '.tmp-'

export interface WikiFileEntry {
  name: string
  kind: 'file' | 'directory' | 'symlink' | 'other'
  size: number
  mtimeMs: number
}

export type WikiFileRead =
  | { ok: true; text: string; bytes: number }
  | { ok: false; reason: 'missing' | 'symlink' | 'not-file' | 'too-large' }

/**
 * File access of the wiki root (ADR 0150). The service gives only validated names.
 * Every path is one level below a wiki directory, so no path leaves the root.
 * Reads open with O_NOFOLLOW; deletion never follows a symbolic link.
 */
export class WikiFilesRepository {
  readonly root: string
  constructor(root: string) {
    this.root = root
  }
  dir(dirSlug: string): string {
    return join(this.root, dirSlug)
  }
  stagingDir(id: string): string {
    return join(this.root, STAGING_PREFIX + id)
  }
  deletingDir(id: string): string {
    return join(this.root, DELETING_PREFIX + id)
  }
  /** Names of directories in the root, also hidden ones. */
  async rootEntries(): Promise<string[]> {
    try {
      return await readdir(this.root)
    } catch (error) {
      if (isSystemError(error, 'ENOENT')) return []
      throw error
    }
  }
  /** True when the path is a real directory, not a symbolic link. */
  async isDirectory(path: string): Promise<boolean> {
    try {
      return (await lstat(path)).isDirectory()
    } catch (error) {
      if (isSystemError(error, 'ENOENT') || isSystemError(error, 'ENOTDIR')) {
        return false
      }
      throw error
    }
  }
  async assertDirectory(path: string): Promise<void> {
    const stat = await lstat(path).catch(() => null)
    if (stat && !stat.isDirectory()) {
      throw new WikiUnsafePathError(
        'The wiki directory is a symbolic link or a file. GitHuman does not follow it.'
      )
    }
  }
  /** Entries of one directory without following symbolic links. */
  async list(dir: string): Promise<WikiFileEntry[]> {
    await this.assertDirectory(dir)
    let names: string[]
    try {
      names = await readdir(dir)
    } catch (error) {
      if (isSystemError(error, 'ENOENT')) return []
      throw error
    }
    const entries: WikiFileEntry[] = []
    for (const name of names) {
      const stat = await lstat(join(dir, name)).catch(() => null)
      if (!stat) continue
      entries.push({
        name,
        kind: stat.isSymbolicLink()
          ? 'symlink'
          : stat.isDirectory()
            ? 'directory'
            : stat.isFile()
              ? 'file'
              : 'other',
        size: stat.size,
        mtimeMs: stat.mtimeMs
      })
    }
    return entries.sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    )
  }
  async read(
    path: string,
    maxBytes = WIKI_PAGE_MAX_BYTES
  ): Promise<WikiFileRead> {
    let file
    try {
      file = await open(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
      )
    } catch (error) {
      if (isSystemError(error, 'ENOENT') || isSystemError(error, 'ENOTDIR')) {
        return { ok: false, reason: 'missing' }
      }
      if (isSystemError(error, 'ELOOP')) return { ok: false, reason: 'symlink' }
      throw error
    }
    try {
      const stat = await file.stat()
      if (!stat.isFile()) return { ok: false, reason: 'not-file' }
      if (stat.size > maxBytes) return { ok: false, reason: 'too-large' }
      const buffer = await file.readFile()
      if (buffer.length > maxBytes) return { ok: false, reason: 'too-large' }
      return { ok: true, text: buffer.toString('utf8'), bytes: buffer.length }
    } finally {
      await file.close()
    }
  }
  /** Writes a journal entry of the directory after a package publish. */
  async syncDirectory(dir: string): Promise<void> {
    let handle
    try {
      handle = await open(
        dir,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY
      )
      await handle.sync()
    } catch (error) {
      // Some platforms do not allow fsync of a directory. The files are already synced.
      if (
        !isSystemError(error, 'EINVAL') &&
        !isSystemError(error, 'EISDIR') &&
        !isSystemError(error, 'ENOTSUP')
      ) {
        throw error
      }
    } finally {
      await handle?.close()
    }
  }
  /** Writes a temporary file and renames it over the target. */
  async writeAtomic(dir: string, name: string, text: string): Promise<void> {
    await this.assertDirectory(dir)
    const target = join(dir, name)
    const existing = await lstat(target).catch(() => null)
    if (existing && !existing.isFile()) {
      throw new WikiUnsafePathError(
        `${name} is a symbolic link or a directory. GitHuman does not replace it.`
      )
    }
    const temporary = join(dir, `${TEMP_PREFIX}${randomUUID()}`)
    const file = await open(
      temporary,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW,
      0o644
    )
    try {
      await file.writeFile(text)
      await file.sync()
    } catch (error) {
      await file.close()
      await unlink(temporary).catch(() => undefined)
      throw error
    }
    await file.close()
    try {
      await rename(temporary, target)
    } catch (error) {
      await unlink(temporary).catch(() => undefined)
      throw error
    }
  }
  /**
   * Removes one regular file. A symbolic link or a directory is refused: the
   * wiki never deletes what it does not own. A missing file is not an error.
   */
  async removeFile(dir: string, name: string): Promise<void> {
    await this.assertDirectory(dir)
    const target = join(dir, name)
    const existing = await lstat(target).catch(() => null)
    if (!existing) return
    if (!existing.isFile()) {
      throw new WikiUnsafePathError(
        `${name} is a symbolic link or a directory. GitHuman does not delete it.`
      )
    }
    await unlink(target)
  }
  /** Creates a complete wiki directory in a staging place, then renames it. */
  async initialize(
    id: string,
    dirSlug: string,
    files: Readonly<Record<string, string>>
  ): Promise<void> {
    const target = this.dir(dirSlug)
    if (await this.isDirectory(target)) return
    await mkdir(this.root, { recursive: true })
    const staging = this.stagingDir(id)
    await this.removeTree(staging)
    await mkdir(join(staging, WIKI_RAW_DIR), { recursive: true })
    await mkdir(join(staging, '.obsidian'), { recursive: true })
    for (const [name, text] of Object.entries(files)) {
      await this.writeAtomic(
        name.includes('/') ? join(staging, name.split('/')[0] ?? '') : staging,
        name.split('/').at(-1) ?? name,
        text
      )
    }
    await rename(staging, target)
  }
  /**
   * Moves a wiki directory out of sight, then removes it.
   * A symbolic link in place of the directory is unlinked, never followed.
   */
  async removeWiki(id: string, dirSlug: string): Promise<void> {
    const deleting = this.deletingDir(id)
    const target = this.dir(dirSlug)
    const stat = await lstat(target).catch(() => null)
    if (stat?.isSymbolicLink()) {
      await unlink(target)
    } else if (stat) {
      await rename(target, deleting)
    }
    await this.removeTree(deleting)
    await this.removeTree(this.stagingDir(id))
  }
  /** fs.rm unlinks symbolic links inside the tree and does not follow them. */
  async removeTree(path: string): Promise<void> {
    const stat = await lstat(path).catch(() => null)
    if (!stat) return
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      await unlink(path)
      return
    }
    await rm(path, { recursive: true, force: true })
  }
}
