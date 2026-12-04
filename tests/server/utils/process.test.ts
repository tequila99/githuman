import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  processExists,
  processRestarted,
  processStartTime
} from '../../../src/server/utils/process.ts'

test('processExists tells a live process from a missing one', () => {
  assert.equal(processExists(process.pid), true)
  assert.equal(processExists(999_999_999), false)
})

test('processRestarted compares the start time of the PID', t => {
  const started = processStartTime(process.pid)
  if (started === null) {
    t.skip('no /proc on this platform')
    return
  }
  assert.equal(processRestarted(process.pid, started), false)
  assert.equal(processRestarted(process.pid, 'other'), true)
  assert.equal(processRestarted(process.pid, null), false)
})
