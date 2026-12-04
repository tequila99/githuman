import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { startPolling } from '../../../src/server/utils/poll.ts'

test('a slow run delays the next one and close stops the loop', async () => {
  let runs = 0
  let release: (() => void) | undefined
  const gate = new Promise<void>(resolve => {
    release = resolve
  })
  const poll = startPolling(async () => {
    runs++
    if (runs === 1) await gate
  }, 10)
  await delay(50)
  assert.equal(runs, 1, 'the second run waits for the first one')
  release?.()
  await delay(50)
  assert.ok(runs >= 2, 'the loop continues after the first run')
  poll.close()
  const stopped = runs
  await delay(40)
  assert.equal(runs, stopped, 'close stops the loop')
})

test('a rejected run does not stop the loop', async () => {
  let runs = 0
  const poll = startPolling(async () => {
    runs++
    if (runs === 1) throw new Error('failed')
  }, 10)
  await delay(50)
  poll.close()
  assert.ok(runs >= 2)
})
