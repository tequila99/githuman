import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readTurnUsage } from '../../../../src/server/adapters/agents/turn-usage.ts'

test('turn usage copies billing counters without metadata and preserves unknown fields', () => {
  assert.deepEqual(
    readTurnUsage({
      totalTokens: 25,
      inputTokens: 10,
      outputTokens: 5,
      cachedReadTokens: 10,
      thoughtTokens: null,
      _meta: { authorization: 'secret' },
      unknown: 99
    }),
    { totalTokens: 25, inputTokens: 10, outputTokens: 5, cachedReadTokens: 10 }
  )
  assert.deepEqual(
    readTurnUsage({ totalTokens: 0, inputTokens: 0, outputTokens: 0 }),
    {
      totalTokens: 0,
      inputTokens: 0,
      outputTokens: 0
    }
  )
})

test('missing or invalid billing counters never become measured zeros', () => {
  for (const bad of [undefined, null, {}, { used: 100, size: 1000 }]) {
    assert.equal(readTurnUsage(bad), undefined)
  }
  for (const field of [
    'totalTokens',
    'inputTokens',
    'outputTokens',
    'cachedReadTokens',
    'thoughtTokens'
  ]) {
    for (const value of [
      -1,
      0.1,
      Infinity,
      NaN,
      '3',
      Number.MAX_SAFE_INTEGER + 1
    ]) {
      assert.equal(
        readTurnUsage({
          totalTokens: 3,
          inputTokens: 2,
          outputTokens: 1,
          [field]: value
        }),
        undefined
      )
    }
  }
})
