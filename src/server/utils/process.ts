import { readFileSync } from 'node:fs'
import { isSystemError } from './system-error.ts'

// Field 22 of /proc/<pid>/stat is the process start time in clock ticks.
const START_TIME_FIELD = 19

/** Start time of a process, or null when /proc is not available. */
export function processStartTime(pid: number): string | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    // The command name can contain spaces and parentheses; fields follow the last ')'.
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
    return fields[START_TIME_FIELD] ?? null
  } catch {
    return null
  }
}

/** True when the process exists. EPERM means it belongs to another user. */
export function processExists(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return !isSystemError(error, 'ESRCH')
  }
}

/** True when the PID now belongs to another process with a different start time. */
export function processRestarted(pid: number, started: string | null): boolean {
  if (started === null) return false
  const current = processStartTime(pid)
  return current !== null && current !== started
}
