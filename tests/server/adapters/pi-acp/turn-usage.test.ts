import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PiTurnUsage } from '../../../../src/server/adapters/pi-acp/turn-usage.ts'

function message(responseId: string, extra: Record<string, unknown> = {}) {
  return {
    role: 'assistant',
    responseId,
    usage: {
      totalTokens: 33,
      input: 10,
      output: 5,
      cacheRead: 11,
      cacheWrite: 7,
      reasoning: 2,
      ...extra
    }
  }
}

test('Pi sums calls once and does not add reasoning to output twice', () => {
  const usage = new PiTurnUsage()
  assert.equal(usage.result(), undefined)
  usage.add({ role: 'user' })
  usage.add(message('a'))
  usage.add(message('a'))
  usage.add(message('b'))
  assert.deepEqual(usage.result(), {
    totalTokens: 66,
    inputTokens: 20,
    outputTokens: 10,
    cachedReadTokens: 22,
    cachedWriteTokens: 14,
    thoughtTokens: 4
  })
  const copy = usage.result()!
  copy.inputTokens = 999
  assert.equal(usage.result()?.inputTokens, 20)
  assert.equal(new PiTurnUsage().result(), undefined)
})

test('Pi preserves unknown reasoning and rejects incomplete or overflowing totals', () => {
  const usage = new PiTurnUsage()
  usage.add(message('a'))
  usage.add(message('b', { reasoning: undefined }))
  assert.equal(usage.result()?.thoughtTokens, undefined)
  usage.add({ role: 'assistant' })
  assert.equal(usage.result(), undefined)
  usage.add(message('c'))
  assert.equal(usage.result(), undefined)
  const overflow = new PiTurnUsage()
  overflow.add(message('a', { totalTokens: Number.MAX_SAFE_INTEGER }))
  overflow.add(message('b'))
  assert.equal(overflow.result(), undefined)
})
