import { readdir } from 'node:fs/promises'
import { posix } from 'node:path'
import { IGNORED_DIR_NAMES } from '../utils/ignored-dirs.ts'
import { getFilesAtRef, resolveWithinRepo } from './git.service.ts'

// Directories with credentials. Git ignores them in most setups, so the walk without Git skips them.
const SENSITIVE_DIR_NAMES: ReadonlySet<string> = new Set([
  '.ssh',
  '.gnupg',
  '.aws'
])
// Upper bound of the list, so a huge directory cannot exhaust memory.
export const MAX_WORKTREE_FILES = 20000
// Upper bound of the directory depth below the root.
export const MAX_WORKTREE_DEPTH = 24
// Upper bound of the walk time. A slow disk returns a partial list.
export const MAX_WORKTREE_MS = 5000

export interface WorktreeFiles {
  files: string[]
  /** The walk stopped at a limit. */
  truncated: boolean
}

/**
 * Lists the files below `root` without Git. It skips ignored directory names
 * sensitive directories and symbolic links, so the walk cannot leave the root (ADR 0138).
 */
export async function listWorktreeFiles(root: string): Promise<WorktreeFiles> {
  const files: string[] = []
  const deadline = Date.now() + MAX_WORKTREE_MS
  let truncated = false

  async function walk(relative: string, depth: number): Promise<void> {
    if (truncated) {
      return
    }
    let entries
    try {
      entries = await readdir(resolveWithinRepo(root, relative), {
        withFileTypes: true
      })
    } catch {
      return // The directory is gone or unreadable.
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    for (const entry of entries) {
      if (files.length >= MAX_WORKTREE_FILES || Date.now() > deadline) {
        truncated = true
        return
      }
      const path = posix.join(relative, entry.name)
      if (entry.isDirectory()) {
        if (
          IGNORED_DIR_NAMES.has(entry.name) ||
          SENSITIVE_DIR_NAMES.has(entry.name)
        ) {
          continue
        }
        if (depth >= MAX_WORKTREE_DEPTH) {
          truncated = true
          continue
        }
        await walk(path, depth + 1)
      } else if (entry.isFile()) {
        files.push(path)
      }
    }
  }

  await walk('', 0)
  return { files: files.sort(), truncated }
}

/** Working-tree file list: Git when a repository exists, a directory walk otherwise. */
export async function listProjectFiles(
  root: string,
  isRepository: boolean
): Promise<WorktreeFiles> {
  if (isRepository) {
    return { files: await getFilesAtRef(root, 'WORKTREE'), truncated: false }
  }
  return listWorktreeFiles(root)
}
