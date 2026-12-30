import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TurnUsageMeter } from '../../../../src/server/services/agent/turn-usage-meter.ts'

function report(cost?: number, currency = 'USD') {
  return {
    type: 'usage' as const,
    used: 10,
    size: 100,
    ...(cost === undefined ? {} : { cost, currency })
  }
}
const cost = (meter: TurnUsageMeter) => meter.finish(undefined, undefined)?.cost

test('a turn is charged once, with the reports that came between turns', () => {
  const meter = new TurnUsageMeter()
  meter.observe(report(0.1))
  meter.observe(report(0.25))
  assert.equal(cost(meter)?.amount, 0.25)
  assert.equal(meter.finish(undefined, undefined), undefined)
  meter.observe(report(0.3))
  meter.observe(report(0.55))
  assert.deepEqual(cost(meter), {
    amount: 0.3,
    sessionTotal: 0.55,
    currency: 'USD'
  })
  meter.observe(report(0.55))
  assert.equal(cost(meter)?.amount, 0)
})

test('a lower total, a new currency and a reset start from zero', () => {
  const meter = new TurnUsageMeter()
  meter.observe(report(2))
  cost(meter)
  meter.observe(report(0.5))
  assert.equal(cost(meter)?.amount, 0.5)
  meter.observe(report(0.75, 'EUR'))
  assert.equal(cost(meter)?.amount, 0.75)
  meter.reset()
  meter.observe(report(0.9, 'EUR'))
  assert.equal(cost(meter)?.amount, 0.9)
})

test('a reset during a turn invalidates the baseline even when the new total recovers', () => {
  const meter = new TurnUsageMeter()
  meter.observe(report(2))
  cost(meter)
  meter.observe(report(0))
  meter.observe(report(3))
  assert.equal(cost(meter)?.amount, 3)
  meter.observe(report(4))
  assert.equal(cost(meter)?.amount, 1)
})

test('small and large finite charges survive rounding', () => {
  const meter = new TurnUsageMeter()
  for (const amount of [1e-10, 2e-10, Number.MAX_VALUE]) {
    meter.observe(report(amount))
    assert.equal(cost(meter)?.amount, amount === 2e-10 ? 1e-10 : amount)
  }
})

test('unknown and invalid parts are omitted instead of becoming zero', () => {
  const meter = new TurnUsageMeter()
  const tokens = { totalTokens: 1, inputTokens: 1, outputTokens: 0 }
  assert.deepEqual(meter.finish(tokens, undefined), { tokens })
  meter.observe(report())
  assert.deepEqual(meter.finish(undefined, undefined), {
    context: { used: 10, size: 100 }
  })
  meter.observe({ type: 'usage', used: -1, size: 0, cost: -1, currency: 'USD' })
  meter.observe({ type: 'usage', used: 1.5, size: 10, cost: 1, currency: '$' })
  meter.observe({ type: 'usage', used: 1, size: 0, cost: Number.NaN })
  assert.equal(meter.finish(undefined, undefined), undefined)
})
