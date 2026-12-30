import { test } from 'node:test'
import assert from 'node:assert/strict'
import { limitColor, limitWindowName } from '@/utils/agent-limits'
import type { AgentLimitWindow } from '@/api/types'

const window: AgentLimitWindow = {
  id: 'w',
  kind: 'other',
  label: 'Spark',
  durationMinutes: null,
  usedPercent: 1,
  resetsAt: null,
  resetsText: null
}

test('a window is named by its kind, its length or the agent', () => {
  const name = (extra: Partial<AgentLimitWindow>) => {
    const { key, count } = limitWindowName({ ...window, ...extra })
    return [key, count]
  }
  assert.deepEqual(name({ kind: 'week', durationMinutes: 10_080 }), ['week', 0])
  assert.deepEqual(name({ durationMinutes: 1440 }), ['hours', 24])
  assert.deepEqual(name({ durationMinutes: 90 }), ['minutes', 90])
  assert.deepEqual(name({}), [null, 0])
  assert.equal(limitWindowName(window).label, 'Spark')
})

test('the color changes near the limit and at the limit', () => {
  assert.deepEqual([79, 80, 100, 120].map(limitColor), [
    'primary',
    'warning',
    'negative',
    'negative'
  ])
})
