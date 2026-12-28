import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatCost, tokenRows } from '@/utils/journal-usage'

test('token rows omit unknown counters and keep measured zeros', () => {
  const rows = tokenRows({
    totalTokens: 5,
    inputTokens: 5,
    outputTokens: 0,
    cachedReadTokens: 0
  })
  assert.deepEqual(
    rows.map(row => row.key),
    ['total', 'input', 'output', 'cachedRead']
  )
  assert.equal(rows[2]?.value, '0')
})

test('a cost below one cent stays visible', () => {
  assert.match(formatCost(0.0012, 'USD'), /0[.,]0012/)
  assert.match(formatCost(0.00004, 'USD'), /0[.,]00004/)
  assert.doesNotMatch(formatCost(0, 'USD'), /[1-9]/)
})
