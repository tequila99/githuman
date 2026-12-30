import { execFile } from 'node:child_process'
import { isFiniteNumber, isRecord } from '../../../../shared/utils/guards.ts'
import { toIsoString } from '../../../../shared/utils/date.ts'
import type { AgentLimitWindow } from '../../../../shared/agent-limits/types.ts'
import { localOpencodeLaunch } from '../../opencode/launch.ts'
import {
  PROBE_MAX_OUTPUT_BYTES,
  PROBE_TIMEOUT_MS,
  probeLaunch,
  type AgentLimitProbe,
  type AgentLimitReading
} from './probe.ts'

// A private server ends with the command, so the check leaves no service behind.
const USAGE_ARGS = [
  'api',
  '--standalone',
  'get',
  '/api/experimental/usage/limits'
]
// Meters of the OpenCode Go plan, in the order of the UI.
const GO_METERS = [
  { id: 'rolling', kind: 'session' },
  { id: 'weekly', kind: 'week' },
  { id: 'monthly', kind: 'month' }
] as const

/**
 * Reads the Go meters. Only named fields are copied: the answer also has the
 * workspace id and name, which must not leave this function. Undefined without
 * a signed-in Go plan.
 */
export function parseOpencodeUsage(
  output: string
): AgentLimitReading | undefined {
  let answer: unknown
  try {
    answer = JSON.parse(output)
  } catch {
    return undefined
  }
  if (!isRecord(answer) || !isRecord(answer.data)) return undefined
  const { go } = answer.data
  if (!isRecord(go)) return undefined
  const windows: AgentLimitWindow[] = []
  let reached = false
  for (const { id, kind } of GO_METERS) {
    const meter = go[id]
    if (
      !isRecord(meter) ||
      !isFiniteNumber(meter.percent) ||
      meter.percent < 0
    ) {
      continue
    }
    reached ||= meter.limited === true || meter.percent >= 100
    const resets = new Date(
      isFiniteNumber(meter.resetsAt) && meter.resetsAt > 0
        ? meter.resetsAt
        : NaN
    )
    windows.push({
      id,
      kind,
      label: null,
      durationMinutes: null,
      usedPercent: meter.percent,
      resetsAt: Number.isNaN(resets.getTime())
        ? null
        : toIsoString(resets.getTime()),
      resetsText: null
    })
  }
  return windows.length > 0 ? { windows, reached } : undefined
}

export const probeOpencodeLimits: AgentLimitProbe = async (preset, signal) => {
  // The official installer does not always add the CLI to the server PATH.
  const local = localOpencodeLaunch().command
  const { command, cwd, env } = probeLaunch(
    'opencode',
    preset,
    local === 'opencode' ? undefined : local
  )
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
    child.stdin?.on('error', () => {})
    child.stdin?.end()
  })
  const reading = parseOpencodeUsage(output)
  if (!reading) throw new Error('No OpenCode Go usage in the answer')
  return reading
}
