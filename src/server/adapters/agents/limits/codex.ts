import { spawn } from 'node:child_process'
import { isFiniteNumber, isRecord } from '../../../../shared/utils/guards.ts'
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

const SESSION_MINUTES = 5 * 60
const WEEK_MINUTES = 7 * 24 * 60
// Main limit of the subscription; it needs no name of its own.
const GENERAL_LIMIT_ID = 'codex'
// Largest time that a JavaScript date can hold, in seconds.
const MAX_UNIX_SECONDS = 8.64e12
const INITIALIZE_ID = 1
const LIMITS_ID = 2
// Time for a normal exit after the input closes.
const EXIT_GRACE_MS = 1_000

/**
 * Reads `account/rateLimits/read`. Only named fields are copied: the answer also
 * has the account id, which must not leave this function.
 */
export function parseCodexRateLimits(
  result: unknown
): AgentLimitReading | undefined {
  if (!isRecord(result)) return undefined
  const byId = isRecord(result.rateLimitsByLimitId)
    ? readLimits(Object.entries(result.rateLimitsByLimitId))
    : undefined
  return byId ?? readLimits([[GENERAL_LIMIT_ID, result.rateLimits]])
}

function readLimits(
  limits: [string, unknown][]
): AgentLimitReading | undefined {
  const windows: AgentLimitWindow[] = []
  let reached = false
  for (const [id, limit] of limits) {
    if (!isRecord(limit)) continue
    // A spending cap can block usage before either time window is full.
    if (
      limit.spendControlReached === true ||
      typeof limit.rateLimitReachedType === 'string'
    ) {
      reached = true
    }
    const name =
      typeof limit.limitName === 'string' && limit.limitName !== ''
        ? limit.limitName
        : id
    const label =
      id === GENERAL_LIMIT_ID ? null : name.slice(0, MAX_LIMIT_TEXT_CHARS)
    for (const slot of ['primary', 'secondary']) {
      const window = readWindow(`${id}:${slot}`, label, limit[slot])
      if (window && windows.length < MAX_LIMIT_WINDOWS) windows.push(window)
    }
  }
  if (windows.length === 0 && !reached) return undefined
  return {
    windows,
    reached: reached || windows.some(window => window.usedPercent >= 100)
  }
}

function readWindow(
  id: string,
  label: string | null,
  value: unknown
): AgentLimitWindow | undefined {
  if (
    !isRecord(value) ||
    !isFiniteNumber(value.usedPercent) ||
    value.usedPercent < 0
  ) {
    return undefined
  }
  const { windowDurationMins: minutes, resetsAt } = value
  const duration =
    typeof minutes === 'number' && Number.isSafeInteger(minutes) && minutes > 0
      ? minutes
      : null
  return {
    id: id.slice(0, MAX_LIMIT_TEXT_CHARS),
    kind:
      duration === SESSION_MINUTES
        ? 'session'
        : duration === WEEK_MINUTES
          ? 'week'
          : 'other',
    label,
    durationMinutes: duration,
    usedPercent: value.usedPercent,
    resetsAt:
      isFiniteNumber(resetsAt) && resetsAt > 0 && resetsAt <= MAX_UNIX_SECONDS
        ? toIsoString(resetsAt * 1000)
        : null,
    resetsText: null
  }
}

export const probeCodexLimits: AgentLimitProbe = async (preset, signal) => {
  const { command, cwd, env } = probeLaunch('codex', preset)
  const result = await requestRateLimits(command, cwd, env, signal)
  const reading = parseCodexRateLimits(result)
  if (!reading) throw new Error('Unknown format of the Codex limits')
  return reading
}

/** One JSON-RPC exchange with `codex app-server`, one JSON message per line. */
function requestRateLimits(
  command: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal
): Promise<unknown> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = spawn(command, ['app-server'], {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'ignore']
    })
    const send = (message: object) =>
      child.stdin.write(`${JSON.stringify(message)}\n`)
    // One signal for the caller's stop and for the time limit.
    const stop = AbortSignal.any([
      signal,
      AbortSignal.timeout(PROBE_TIMEOUT_MS)
    ])
    let settled = false
    function finish(settle: () => void): void {
      if (settled) return
      settled = true
      stop.removeEventListener('abort', onStop)
      // The closed input ends the server and also a wrapped child process.
      child.stdin.end()
      const kill = setTimeout(() => child.kill('SIGKILL'), EXIT_GRACE_MS)
      kill.unref()
      child.once('exit', () => clearTimeout(kill))
      settle()
    }
    function fail(message: string): void {
      finish(() => reject(new Error(`Codex app-server ${message}`)))
    }
    function onStop(): void {
      fail(signal.aborted ? 'was stopped' : 'timed out')
    }
    stop.addEventListener('abort', onStop, { once: true })
    child.once('error', error => finish(() => reject(error)))
    child.once('close', () => fail('exited before it answered'))
    // A write after the exit fails; the close event reports the reason.
    child.stdin.on('error', () => {})

    let size = 0
    let rest = ''
    child.stdout.setEncoding('utf-8')
    child.stdout.on('data', (chunk: string) => {
      if (settled) return
      size += Buffer.byteLength(chunk)
      if (size > PROBE_MAX_OUTPUT_BYTES) {
        fail('sent too much output')
        return
      }
      const lines = (rest + chunk).split('\n')
      rest = lines.pop() ?? ''
      for (const line of lines) receive(line)
    })
    function receive(line: string): void {
      let message: unknown
      try {
        message = JSON.parse(line)
      } catch {
        return
      }
      // Notifications and requests of the server have a method.
      if (!isRecord(message) || 'method' in message) return
      if (message.id !== INITIALIZE_ID && message.id !== LIMITS_ID) return
      if (!('result' in message)) {
        fail('returned an error')
      } else if (message.id === INITIALIZE_ID) {
        send({ method: 'initialized' })
        send({ id: LIMITS_ID, method: 'account/rateLimits/read' })
      } else {
        const { result } = message
        finish(() => resolve(result))
      }
    }
    send({
      id: INITIALIZE_ID,
      method: 'initialize',
      params: { clientInfo: { name: 'githuman', version: '1' } }
    })
  })
}
