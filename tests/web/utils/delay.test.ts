import { test } from 'node:test'
import assert from 'node:assert/strict'
import { delay } from '@/utils/delay'

test('delay resolves only after the given time', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let done = false
  const waiting = (async () => {
    await delay(1000)
    done = true
  })()
  t.mock.timers.tick(999)
  await Promise.resolve()
  assert.equal(done, false)
  t.mock.timers.tick(1)
  await waiting
  assert.equal(done, true)
})

test('delay(0) resolves after the current macrotask', async () => {
  const order: string[] = []
  const waiting = delay(0).then(() => order.push('delay'))
  await Promise.resolve()
  order.push('microtask')
  await waiting
  assert.deepEqual(order, ['microtask', 'delay'])
})
