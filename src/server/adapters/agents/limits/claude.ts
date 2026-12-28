import { execFile } from 'node:child_process'
import { isRecord } from '../../../../shared/utils/guards.ts'
import { toIsoString } from '../../../../shared/utils/date.ts'
import type { AgentLimitWindow } from '../../../../shared/agent-limits/types.ts'
import {
  MAX_LIMIT_TEXT_CHARS,
  MAX_LIMIT_WINDOWS,
  PROBE_MAX_OUTPUT_BYTES,
  PROBE_TIMEOUT_MS,
  probeLaunch,
  type AgentLimitProbe,
  type AgentLimitReading
} from './probe.ts'

// `/usage` runs inside the CLI and uses no tokens. The check repeats, so it must
// not start the hooks and MCP servers of the user each time.
const USAGE_ARGS = [
  '-p',
  '/usage',
  '--output-format',
  'json',
  '--no-session-persistence',
  '--strict-mcp-config',
  // A CLI version that sends `/usage` to the model must not get tools.
  '--tools=',
  '--settings',
  '{"disableAllHooks":true}'
]
// Starts at column 0, so the indented advice lines ("  64%  Trim …") do not match.
const WINDOW_LINE = /^(\S.*?): (\d+(?:\.\d+)?)% used(?: · (.*))?$/
// "Current week (all models)" gives the length and the scope of a window.
const WINDOW_NAME = /^Current (session|week)(?: \((.+)\))?$/
// Scope of the general weekly limit; it needs no name of its own.
const GENERAL_SCOPE = 'all models'
const RESET_PREFIX = 'resets '
// "Dec 28, 8pm (Europe/Moscow)" or "Jan 1, 2027, 7:30pm (Europe/Moscow)".
const RESET_TIME =
  /^([A-Z][a-z]{2}) (\d{1,2})(?:, (\d{4}))?(?:,| at) (\d{1,2})(?::(\d{2}))?(am|pm) \(([^)]+)\)$/
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
]

/** Undefined when the output is an error or has no known limit line. */
export function parseClaudeUsage(
  output: string,
  now: number = Date.now()
): AgentLimitReading | undefined {
  let answer: unknown
  try {
    answer = JSON.parse(output)
  } catch {
    return undefined
  }
  if (
    !isRecord(answer) ||
    answer.is_error !== false ||
    typeof answer.result !== 'string'
  ) {
    return undefined
  }
  const windows = new Map<string, AgentLimitWindow>()
  for (const line of answer.result.split(/\r?\n/)) {
    if (windows.size >= MAX_LIMIT_WINDOWS) break
    const window = parseWindow(line, now)
    if (window && !windows.has(window.id)) windows.set(window.id, window)
  }
  if (windows.size === 0) return undefined
  const list = [...windows.values()]
  return {
    windows: list,
    reached: list.some(window => window.usedPercent >= 100)
  }
}

function parseWindow(line: string, now: number): AgentLimitWindow | undefined {
  const [, rawName, percent, details = ''] = WINDOW_LINE.exec(line) ?? []
  if (rawName === undefined) return undefined
  const name = rawName.slice(0, MAX_LIMIT_TEXT_CHARS)
  const [, kind, scope] = WINDOW_NAME.exec(name) ?? []
  const reset = details
    .split(' · ')
    .find(part => part.startsWith(RESET_PREFIX))
    ?.slice(RESET_PREFIX.length)
    .trim()
  const resetsAt = reset ? parseResetTime(reset, now) : null
  return {
    id: name,
    kind: kind === 'session' || kind === 'week' ? kind : 'other',
    label: kind ? (scope && scope !== GENERAL_SCOPE ? scope : null) : name,
    durationMinutes: null,
    usedPercent: Number(percent),
    resetsAt: resetsAt === null ? null : toIsoString(resetsAt),
    resetsText:
      reset && resetsAt === null ? reset.slice(0, MAX_LIMIT_TEXT_CHARS) : null
  }
}

/** UTC milliseconds, or null for a format that is not known. */
function parseResetTime(text: string, now: number): number | null {
  const match = RESET_TIME.exec(text)
  if (!match) return null
  const [, monthName, day, year, hour12, minute = '0', half, zone] = match
  const month = MONTHS.indexOf(monthName ?? '')
  const hour = Number(hour12)
  if (month < 0 || hour < 1 || hour > 12 || !zone) return null
  const time = [
    month,
    Number(day),
    (hour % 12) + (half === 'pm' ? 12 : 0),
    Number(minute)
  ] as const
  if (year) return zonedTime(Number(year), ...time, zone)
  // Without a year the date is the one nearest to now, also around New Year.
  const current = new Date(now).getUTCFullYear()
  const candidates = [current - 1, current, current + 1].flatMap(
    value => zonedTime(value, ...time, zone) ?? []
  )
  return candidates.reduce<number | null>(
    (best, value) =>
      best === null || Math.abs(value - now) < Math.abs(best - now)
        ? value
        : best,
    null
  )
}

/** UTC milliseconds of a wall-clock time in an IANA zone. */
function zonedTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  zone: string
): number | null {
  const wall = Date.UTC(year, month, day, hour, minute)
  const date = new Date(wall)
  // Reject dates that roll over, for example Feb 30.
  if (
    date.getUTCMonth() !== month ||
    date.getUTCDate() !== day ||
    minute > 59
  ) {
    return null
  }
  try {
    // The second pass corrects a guess on the other side of a clock change.
    const guess = wall - zoneOffset(wall, zone)
    return wall - zoneOffset(guess, zone)
  } catch {
    // The zone is not known on this machine.
    return null
  }
}

/** Difference between the wall clock of the zone and UTC at one moment. */
function zoneOffset(at: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric'
  }).formatToParts(at)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find(item => item.type === type)?.value)
  return (
    Date.UTC(
      part('year'),
      part('month') - 1,
      part('day'),
      part('hour'),
      part('minute')
    ) - at
  )
}

export const probeClaudeLimits: AgentLimitProbe = async (preset, signal) => {
  const { command, cwd, env } = probeLaunch('claude', preset)
  const output = await new Promise<string>((resolve, reject) => {
    const child = execFile(
      command,
      USAGE_ARGS,
      {
        cwd,
        env,
        signal,
        timeout: PROBE_TIMEOUT_MS,
        maxBuffer: PROBE_MAX_OUTPUT_BYTES,
        killSignal: 'SIGKILL'
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout))
    )
    // The CLI waits for piped input before it answers.
    child.stdin?.on('error', () => {})
    child.stdin?.end()
  })
  const reading = parseClaudeUsage(output)
  if (!reading) throw new Error('Unknown format of the Claude usage')
  return reading
}
