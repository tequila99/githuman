import type { AgentTurnUsage } from '../../../shared/agents/types.ts'
import { isRecord } from '../../../shared/utils/guards.ts'

// Missing optional counters remain unknown rather than becoming measured zeros.
const OPTIONAL_FIELDS = [
  'thoughtTokens',
  'cachedReadTokens',
  'cachedWriteTokens'
] as const

export function readTurnUsage(value: unknown): AgentTurnUsage | undefined {
  if (!isRecord(value)) return undefined
  if (
    !valid(value.totalTokens) ||
    !valid(value.inputTokens) ||
    !valid(value.outputTokens)
  ) {
    return undefined
  }
  const usage: AgentTurnUsage = {
    totalTokens: value.totalTokens,
    inputTokens: value.inputTokens,
    outputTokens: value.outputTokens
  }
  for (const field of OPTIONAL_FIELDS) {
    const count = value[field]
    if (count === undefined || count === null) continue
    if (!valid(count)) return undefined
    usage[field] = count
  }
  return usage
}

function valid(count: unknown): count is number {
  return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0
}
