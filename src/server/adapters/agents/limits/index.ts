import type { AgentLimitProbe } from './probe.ts'
import { probeClaudeLimits } from './claude.ts'
import { probeCodexLimits } from './codex.ts'
import { probeOpencodeLimits } from './opencode.ts'

/** Probes by preset id. Other agents have no documented source of limits (ADR 0123). */
export const AGENT_LIMIT_PROBES: Readonly<Record<string, AgentLimitProbe>> = {
  claude: probeClaudeLimits,
  codex: probeCodexLimits,
  opencode: probeOpencodeLimits
}
