import type { AgentTurnUsage } from '../../../shared/agents/types.ts'
import type { JournalModelUsage } from '../../../shared/task-journal/types.ts'
import { isRecord } from '../../../shared/utils/guards.ts'

// An agent must report these counters, or its report is not usable.
const REQUIRED_FIELDS = ['totalTokens', 'inputTokens', 'outputTokens'] as const
// Missing optional counters remain unknown rather than becoming measured zeros.
const OPTIONAL_FIELDS = [
  'thoughtTokens',
  'cachedReadTokens',
  'cachedWriteTokens'
] as const
// The journal keeps these numeric fields, although their names look like credentials.
export const TURN_USAGE_FIELDS: ReadonlySet<string> = new Set([
  ...REQUIRED_FIELDS,
  ...OPTIONAL_FIELDS
])
// Bound the untrusted model list that one journal entry can store.
const MAX_USAGE_MODELS = 20
// Bound an untrusted model name; real identifiers are much shorter.
const MAX_MODEL_NAME_CHARS = 200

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

/**
 * Reads `_meta.quota.model_usage` of a prompt response. The Claude and Codex
 * adapters send it, but ACP does not define it. Claude includes subagents here
 * and not in `usage`. One bad row rejects the list: a partial list looks complete.
 */
export function readModelUsage(
  response: unknown
): JournalModelUsage[] | undefined {
  const { _meta: meta } = isRecord(response) ? response : {}
  const quota = isRecord(meta) ? meta.quota : undefined
  const rows = isRecord(quota) ? quota.model_usage : undefined
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_USAGE_MODELS) {
    return undefined
  }
  const result: JournalModelUsage[] = []
  for (const row of rows) {
    if (
      !isRecord(row) ||
      typeof row.model !== 'string' ||
      !row.model.trim() ||
      row.model.length > MAX_MODEL_NAME_CHARS ||
      !isRecord(row.token_count)
    ) {
      return undefined
    }
    const count = row.token_count
    const tokens = readTurnUsage({
      totalTokens: count.totalTokens,
      inputTokens: count.inputTokens,
      outputTokens: count.outputTokens,
      cachedReadTokens: count.cachedInputTokens,
      cachedWriteTokens: count.cachedWriteTokens ?? count.cacheWriteInputTokens,
      // Only Claude uses zero as a placeholder. Codex reports measured zeros.
      thoughtTokens:
        count.reasoningOutputTokens === 0 &&
        count.cachedWriteTokens !== undefined
          ? undefined
          : count.reasoningOutputTokens
    })
    if (!tokens) return undefined
    result.push({ model: row.model, tokens })
  }
  return result
}

function valid(count: unknown): count is number {
  return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0
}
