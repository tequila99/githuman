import { homedir } from 'node:os'
import type { AgentPreset } from '../../../../shared/agents/types.ts'
import type { AgentLimits } from '../../../../shared/agent-limits/types.ts'
import { resolveOnPath } from '../../../utils/executable.ts'

// A probe that hangs must not block the next check.
export const PROBE_TIMEOUT_MS = 30_000
// The known answers are a few KiB; a larger one is not the expected format.
export const PROBE_MAX_OUTPUT_BYTES = 1024 * 1024
// Names come from the agent and go to the UI, so they need a bound.
export const MAX_LIMIT_TEXT_CHARS = 100
// Protects the response and the UI from a malformed answer.
export const MAX_LIMIT_WINDOWS = 20

export type AgentLimitReading = Pick<AgentLimits, 'windows' | 'reached'>

/** Reads the limits once. Rejects when they are not available. */
export type AgentLimitProbe = (
  preset: AgentPreset,
  signal: AbortSignal
) => Promise<AgentLimitReading>

/**
 * Launch data of a probe. The command is fixed in the code; the preset gives
 * only the environment. The home directory is the working directory, because
 * the repository could add its own agent settings and a shared temporary
 * directory could hold settings of another user.
 */
export function probeLaunch(
  binary: string,
  preset: AgentPreset,
  fallback?: string
): { command: string; cwd: string; env: NodeJS.ProcessEnv } {
  const env = { ...process.env, ...preset.env }
  const command = resolveOnPath(binary, env.PATH) ?? fallback
  if (!command) throw new Error(`"${binary}" is not in PATH`)
  return { command, cwd: env.HOME || homedir(), env }
}
