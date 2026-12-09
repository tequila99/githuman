import { test, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { createEventBatch } from '@/utils/event-batch'

afterEach(() => mock.timers.reset())

function setup() {
  mock.timers.enable({ apis: ['setTimeout'] })
  const flushed: string[][] = []
  const batch = createEventBatch<string>(keys => flushed.push(keys), 100)
  return { flushed, batch }
}

test('the first event of a quiet period runs at once', () => {
  const { flushed, batch } = setup()
  batch.add('a')
  assert.deepEqual(flushed, [['a']])
  batch.dispose()
})

test('events in the window wait and run together, each key once', () => {
  const { flushed, batch } = setup()
  batch.add('a')
  batch.add('b')
  batch.add('c')
  batch.add('b')
  assert.deepEqual(flushed, [['a']])
  mock.timers.tick(100)
  assert.deepEqual(flushed, [['a'], ['b', 'c']])
  batch.dispose()
})

test('a steady stream gives one flush per window and loses no key', () => {
  const { flushed, batch } = setup()
  const keys = Array.from({ length: 10 }, (_, i) => `k${i}`)
  for (const key of keys) {
    batch.add(key)
    mock.timers.tick(30)
  }
  // 300 ms passed: one immediate flush and at most one per full 100 ms window.
  assert.ok(flushed.length <= 4, `flushes: ${flushed.length}`)
  mock.timers.tick(100)
  assert.deepEqual(flushed.flat().sort(), keys)
  batch.dispose()
})

test('a quiet window ends silently and the next event runs at once', () => {
  const { flushed, batch } = setup()
  batch.add('a')
  mock.timers.tick(100)
  assert.deepEqual(flushed, [['a']])
  batch.add('b')
  assert.deepEqual(flushed, [['a'], ['b']])
  batch.dispose()
})

test('dispose drops the waiting keys and the timer', () => {
  const { flushed, batch } = setup()
  batch.add('a')
  batch.add('b')
  batch.dispose()
  mock.timers.tick(500)
  assert.deepEqual(flushed, [['a']])
})
