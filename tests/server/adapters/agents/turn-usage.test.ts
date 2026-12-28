import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  readModelUsage,
  readTurnUsage
} from '../../../../src/server/adapters/agents/turn-usage.ts'

// Counters that both adapters name in the same way.
const COUNT = { totalTokens: 100, inputTokens: 10, outputTokens: 20 }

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

function meta(...rows: unknown[]) {
  return { _meta: { quota: { model_usage: rows } } }
}

test('model usage accepts the field names of the Claude and Codex adapters', () => {
  const result = readModelUsage(
    meta(
      {
        model: 'claude',
        token_count: {
          ...COUNT,
          cachedInputTokens: 60,
          cachedWriteTokens: 10,
          reasoningOutputTokens: 0
        }
      },
      {
        model: 'codex',
        token_count: {
          ...COUNT,
          cachedInputTokens: 60,
          cacheWriteInputTokens: 10,
          reasoningOutputTokens: 5
        }
      }
    )
  )
  const tokens = { ...COUNT, cachedReadTokens: 60, cachedWriteTokens: 10 }
  assert.deepEqual(result, [
    { model: 'claude', tokens },
    { model: 'codex', tokens: { ...tokens, thoughtTokens: 5 } }
  ])
})

test('Codex reports a measured zero for reasoning', () => {
  const token_count = {
    ...COUNT,
    cacheWriteInputTokens: 0,
    reasoningOutputTokens: 0
  }
  assert.equal(
    readModelUsage(meta({ model: 'm', token_count }))?.[0].tokens.thoughtTokens,
    0
  )
})

test('model usage rejects an unknown format as a whole', () => {
  const good = { model: 'm', token_count: COUNT }
  for (const value of [
    undefined,
    null,
    {},
    { _meta: null },
    { _meta: { quota: {} } },
    meta(),
    meta(good, { model: 'm2' }),
    meta(good, { model: '', token_count: COUNT }),
    meta(good, { model: '   ', token_count: COUNT }),
    meta({
      model: 'm',
      token_count: { ...COUNT, reasoningOutputTokens: false }
    }),
    meta({ model: 'm', token_count: { ...COUNT, reasoningOutputTokens: '' } }),
    meta({ model: 'm', token_count: { ...COUNT, totalTokens: '100' } }),
    meta({ model: 'x'.repeat(201), token_count: COUNT }),
    meta(...Array.from({ length: 21 }, () => good))
  ]) {
    assert.equal(readModelUsage(value), undefined)
  }
})
