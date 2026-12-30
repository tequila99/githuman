import type { AgentLimitWindow } from '@/api/types'

// From this share on, the bar warns that the limit is near.
const WARNING_PERCENT = 80
const MINUTES_PER_HOUR = 60

export interface LimitWindowName {
  /** Translation key under `agentLimits`; null when only the agent's name is known. */
  key: 'session' | 'week' | 'month' | 'hours' | 'minutes' | null
  count: number
  label: string | null
}

export function limitWindowName(window: AgentLimitWindow): LimitWindowName {
  const { kind, label, durationMinutes } = window
  if (kind !== 'other') return { key: kind, count: 0, label }
  if (durationMinutes === null) return { key: null, count: 0, label }
  return durationMinutes % MINUTES_PER_HOUR === 0
    ? { key: 'hours', count: durationMinutes / MINUTES_PER_HOUR, label }
    : { key: 'minutes', count: durationMinutes, label }
}

export function limitColor(percent: number): string {
  if (percent >= 100) return 'negative'
  return percent >= WARNING_PERCENT ? 'warning' : 'primary'
}
