import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { RepositoryReason } from '../../shared/app/types.ts'
import { hasErrorCode } from './system-error.ts'

const execFileAsync = promisify(execFile)

export type RepositoryDetection =
  | { available: true; toplevel: string }
  | { available: false; reason: RepositoryReason; detail: string }

/**
 * Git output must stay in English: the reason comes from the error text.
 * GIT_DIR and GIT_WORK_TREE would point git away from the launch directory.
 */
function gitEnv(): NodeJS.ProcessEnv {
  const { GIT_DIR: _gitDir, GIT_WORK_TREE: _workTree, ...env } = process.env
  return { ...env, LC_ALL: 'C' }
}

function errorText(error: unknown): string {
  if (error instanceof Error && 'stderr' in error) {
    const stderr = String(error.stderr).trim()
    if (stderr) {
      return stderr
    }
  }
  return error instanceof Error ? error.message : String(error)
}

/**
 * Finds the Git repository of `cwd`. Never throws: every failure becomes a
 * reason, so the server can start in the mode without a repository (ADR 0138).
 */
export async function detectRepository(
  cwd: string
): Promise<RepositoryDetection> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['rev-parse', '--show-toplevel'],
      { cwd, encoding: 'utf-8', env: gitEnv() }
    )
    const toplevel = stdout.trim()
    if (toplevel) {
      return { available: true, toplevel }
    }
    return { available: false, reason: 'not_repository', detail: '' }
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT', 'EACCES')) {
      return {
        available: false,
        reason: 'git_unavailable',
        detail: errorText(error)
      }
    }
    const detail = errorText(error)
    // A bare repository has no working tree, so there is nothing to show.
    if (
      detail.includes('not a git repository') ||
      detail.includes('must be run in a work tree')
    ) {
      return { available: false, reason: 'not_repository', detail }
    }
    return { available: false, reason: 'git_error', detail }
  }
}

/** One log line for the reasons that need the operator to act. */
export function describeUnavailable(
  detection: Extract<RepositoryDetection, { available: false }>
): string | null {
  if (detection.reason === 'not_repository') {
    return null
  }
  const hint = detection.detail.includes('dubious ownership')
    ? ' Run "git config --global --add safe.directory <path>" to trust this directory.'
    : ''
  return `Git is not available (${detection.reason}): ${detection.detail}.${hint} Running without a repository.`
}
