import type { JournalUsage } from '@/api/types'

// Token counts are long, so they need the digit groups of the browser locale.
const COUNT_FORMATTER = new Intl.NumberFormat()
// One model call can cost less than a cent.
const MAX_COST_DIGITS = 4
// A smaller cost would look like zero with the digit limit above.
const MIN_FIXED_COST = 10 ** -MAX_COST_DIGITS

type TokenCounts = NonNullable<JournalUsage['tokens']>

/** Translation keys under `journal.usage` with the counters that the agent reported. */
export function tokenRows(
  tokens: TokenCounts
): { key: string; value: string }[] {
  const rows: [string, number | undefined][] = [
    ['total', tokens.totalTokens],
    ['input', tokens.inputTokens],
    ['output', tokens.outputTokens],
    ['thought', tokens.thoughtTokens],
    ['cachedRead', tokens.cachedReadTokens],
    ['cachedWrite', tokens.cachedWriteTokens]
  ]
  return rows.flatMap(([key, value]) =>
    value === undefined ? [] : [{ key, value: formatCount(value) }]
  )
}

export function formatCount(value: number): string {
  return COUNT_FORMATTER.format(value)
}

export function formatCost(amount: number, currency: string): string {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    ...(amount > 0 && amount < MIN_FIXED_COST
      ? { maximumSignificantDigits: 2 }
      : { maximumFractionDigits: MAX_COST_DIGITS })
  }).format(amount)
}
