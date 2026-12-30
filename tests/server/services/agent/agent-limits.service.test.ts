import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  AgentLimitsService,
  LIMITS_INTERVAL_MS,
  LIMITS_MIN_INTERVAL_MS,
  LIMITS_STOP_DELAY_MS
} from '../../../../src/server/services/agent/agent-limits.service.ts'
import type { AgentLimitReading } from '../../../../src/server/adapters/agents/limits/probe.ts'
import type { AgentPreset } from '../../../../src/shared/agents/types.ts'

const preset: AgentPreset = {
  id: 'fake',
  title: 'Fake',
  command: 'fake',
  args: [],
  autoApprovesEdits: false
}
const READING: AgentLimitReading = {
  reached: true,
  windows: [
    {
      id: 'a',
      kind: 'session',
      label: null,
      durationMinutes: null,
      usedPercent: 100,
      resetsAt: null,
      resetsText: null
    }
  ]
}

function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  const calls: {
    signal: AbortSignal
    done: (reading?: AgentLimitReading) => Promise<void>
  }[] = []
  let changes = 0
  const service = new AgentLimitsService(
    {
      fake: (_preset, signal) =>
        new Promise((resolve, reject) => {
          calls.push({
            signal,
            done: async reading => {
              if (reading) {
                resolve(reading)
              } else {
                reject(new Error('failed'))
              }
              // Let the service handle the settled probe.
              await new Promise(setImmediate)
            }
          })
        })
    },
    () => changes++
  )
  t.after(() => service.close())
  return {
    service,
    calls,
    changes: () => changes,
    tick: (ms: number) => t.mock.timers.tick(ms)
  }
}

test('the first session starts a check and a failure drops the old numbers', async t => {
  const { service, calls, changes, tick } = setup(t)
  service.sessionOpened(preset, 's1')
  service.sessionOpened(preset, 's2')
  assert.equal(calls.length, 1)
  assert.equal(service.list()[0]?.state, 'loading')
  await calls[0].done(READING)
  assert.deepEqual(service.list(), [
    {
      presetId: 'fake',
      title: 'Fake',
      state: 'available',
      checkedAt: new Date(1_000_000).toISOString(),
      ...READING
    }
  ])
  assert.equal(changes(), 2)

  tick(LIMITS_INTERVAL_MS - 1)
  assert.equal(calls.length, 1)
  tick(1)
  assert.equal(calls.length, 2)
  await calls[1].done()
  const [value] = service.list()
  assert.equal(value?.state, 'unavailable')
  assert.deepEqual(value?.windows, [])
  assert.equal(value?.reached, false)
  // The schedule continues after a failure.
  tick(LIMITS_INTERVAL_MS)
  assert.equal(calls.length, 3)
})

test('turns ask for one check, at most once a minute', async t => {
  const { service, calls, tick } = setup(t)
  service.sessionOpened(preset, 's1')
  // During the check: one repeat, not three, and never in parallel.
  service.turnEnded('fake')
  service.turnEnded('fake')
  service.turnEnded('fake')
  tick(LIMITS_MIN_INTERVAL_MS)
  assert.equal(calls.length, 1)
  await calls[0].done(READING)
  tick(0)
  assert.equal(calls.length, 2)
  await calls[1].done(READING)

  tick(10_000)
  service.turnEnded('fake')
  service.turnEnded('fake')
  tick(LIMITS_MIN_INTERVAL_MS - 10_001)
  assert.equal(calls.length, 2)
  tick(1)
  assert.equal(calls.length, 3)
  await calls[2].done(READING)
  tick(LIMITS_INTERVAL_MS - 1)
  assert.equal(calls.length, 3)
})

test('the checks stop a minute after the last session, unless one opens again', async t => {
  const { service, calls, changes, tick } = setup(t)
  service.sessionOpened(preset, 's1')
  service.sessionOpened(preset, 's2')
  await calls[0].done(READING)
  service.sessionClosed('fake', 's1')
  service.sessionClosed('fake', 's1')
  tick(LIMITS_STOP_DELAY_MS)
  assert.equal(service.list().length, 1)

  service.sessionClosed('fake', 's2')
  tick(LIMITS_STOP_DELAY_MS - 1)
  service.sessionOpened(preset, 's3')
  tick(LIMITS_STOP_DELAY_MS)
  assert.equal(service.list().length, 1)
  assert.equal(calls.length, 1)

  service.sessionClosed('fake', 's3')
  const before = changes()
  tick(LIMITS_STOP_DELAY_MS)
  assert.deepEqual(service.list(), [])
  assert.equal(changes(), before + 1)
  tick(LIMITS_INTERVAL_MS * 2)
  assert.equal(calls.length, 1)
})

test('a chat opened again repeats a failed check, but not an answer', async t => {
  const { service, calls, tick } = setup(t)
  service.sessionOpened(preset, 's1')
  await calls[0].done()
  assert.equal(service.list()[0]?.state, 'unavailable')
  service.sessionClosed('fake', 's1')
  tick(LIMITS_STOP_DELAY_MS - 1)
  // The user may have signed in to the CLI: the reopened chat asks again.
  service.sessionOpened(preset, 's2')
  assert.equal(service.list()[0]?.state, 'unavailable')
  assert.equal(calls.length, 1)
  tick(1)
  assert.equal(calls.length, 2)
  await calls[1].done(READING)
  assert.equal(service.list()[0]?.state, 'available')
  // An available answer needs no check before the periodic timer.
  service.sessionOpened(preset, 's3')
  tick(LIMITS_STOP_DELAY_MS)
  assert.equal(calls.length, 2)
})

test('close aborts a running check, and its late answer changes nothing', async t => {
  const { service, calls, changes, tick } = setup(t)
  service.sessionOpened(preset, 's1')
  service.close()
  assert.equal(calls[0].signal.aborted, true)
  const before = changes()
  await calls[0].done(READING)
  service.sessionOpened(preset, 's2')
  tick(LIMITS_INTERVAL_MS)
  assert.equal(calls.length, 1)
  assert.equal(changes(), before)
  assert.deepEqual(service.list(), [])
})

test('an agent without a source of limits has no entry', t => {
  const { service, changes } = setup(t)
  service.sessionOpened({ ...preset, id: 'cursor' }, 's1')
  service.sessionOpened({ ...preset, id: 'constructor' }, 's2')
  assert.deepEqual(service.list(), [])
  assert.equal(changes(), 0)
})
