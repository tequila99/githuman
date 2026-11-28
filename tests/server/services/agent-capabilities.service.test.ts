import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import {
  AgentCapabilitiesService,
  type CapabilityProbe
} from '../../../src/server/services/agent-capabilities.service.ts'
import { createSessionRegistry } from '../../../src/server/services/agent/session-registry.ts'
import type {
  AgentConfigOption,
  AgentPreset
} from '../../../src/shared/agents/types.ts'

const AGENT = join(import.meta.dirname, '../fixtures/fake-acp-agent.ts')

function preset(env: Record<string, string> = {}): AgentPreset {
  return {
    id: 'fake',
    title: 'Fake',
    command: process.execPath,
    args: [AGENT],
    autoApprovesEdits: false,
    env
  }
}

/** A service over a real registry, so a refresh talks to the fake agent. */
function setup(
  t: TestContext,
  env: Record<string, string> = {},
  now: () => Date = () => new Date()
) {
  const db = createTestDatabase()
  const service = new AgentCapabilitiesService(db, now)
  const registry = createSessionRegistry({
    presets: [preset(env)],
    repositoryPath: process.cwd(),
    onConfig: (presetId, options) => service.record(presetId, options)
  })
  t.after(() => registry.closeAll())
  const probes: { closed: boolean }[] = []
  service.attach({
    presets: () => registry.listPresets(),
    openProbe: async presetId => {
      const probe = await registry.openProbe(presetId)
      const entry = { closed: false }
      probes.push(entry)
      return {
        ...probe,
        close: () => {
          entry.closed = true
          probe.close()
        }
      } satisfies CapabilityProbe
    }
  })
  return { db, registry, service, probes }
}

const select = (
  id: string,
  category: string,
  currentValue: string,
  values: string[]
): AgentConfigOption => ({
  id,
  name: id,
  category,
  type: 'select',
  currentValue,
  options: values.map(value => ({ value, name: value.toUpperCase() }))
})

test('a session records its model list and the levels of its current model only', t => {
  const { service } = setup(t)
  service.record('fake', [
    select('model', 'model', 'm1', ['m1', 'm2']),
    select('effort', 'thought_level', 'low', ['low', 'high'])
  ])
  const first = service.get('fake')
  assert.deepEqual(
    first.models.map(item => [item.value, item.levels?.map(l => l.value)]),
    [
      ['m1', ['low', 'high']],
      ['m2', undefined]
    ]
  )
  assert.equal(first.models[1]?.levels, null)

  // Another session shows m2: both models now have levels.
  service.record('fake', [
    select('model', 'model', 'm2', ['m1', 'm2']),
    select('effort', 'thought_level', 'medium', ['medium'])
  ])
  const second = service.get('fake')
  assert.deepEqual(
    second.models.map(item => item.levels?.map(l => l.value)),
    [['low', 'high'], ['medium']]
  )
})

test('a current model without a level setting records an empty level list', t => {
  const { service } = setup(t)
  service.record('fake', [select('model', 'model', 'm1', ['m1'])])
  assert.deepEqual(service.get('fake').models[0]?.levels, [])
})

test('a model that left the agent list is dropped, settings without models change nothing', t => {
  const { service } = setup(t)
  service.record('fake', [select('model', 'model', 'm1', ['m1', 'm2'])])
  service.record('fake', [select('model', 'model', 'm1', ['m1'])])
  assert.deepEqual(
    service.get('fake').models.map(item => item.value),
    ['m1']
  )
  service.record('fake', [select('mode', 'mode', 'a', ['a', 'b'])])
  assert.equal(service.get('fake').models.length, 1)
})

test('an unchanged list is not written again', t => {
  let tick = 0
  const { service } = setup(
    t,
    {},
    () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++))
  )
  const options = [select('model', 'model', 'm1', ['m1'])]
  service.record('fake', options)
  const first = service.get('fake').updatedAt
  service.record('fake', options)
  assert.equal(service.get('fake').updatedAt, first)
})

test('get of an unknown preset is refused, a known one without data is empty', t => {
  const { service } = setup(t)
  assert.deepEqual(service.get('fake'), {
    presetId: 'fake',
    updatedAt: null,
    models: []
  })
  assert.throws(() => service.get('nope'), {
    code: 'GHT_AGENT_PRESET_NOT_FOUND'
  })
})

test('a refresh reads the levels of every model and closes its session', async t => {
  const { service, probes } = setup(t, {
    FAKE_LEVELS: 'low,high',
    FAKE_LEVELS_M2: 'medium'
  })
  const result = await service.refresh('fake')
  assert.deepEqual(
    result.models.map(item => [item.value, item.levels?.map(l => l.value)]),
    [
      ['m1', ['low', 'high']],
      ['m2', ['medium']],
      ['m3', ['low', 'high']]
    ]
  )
  assert.ok(result.updatedAt)
  assert.deepEqual(probes, [{ closed: true }])
  assert.deepEqual(service.get('fake'), result)
})

test('a refresh of an agent without levels records empty lists', async t => {
  const { service } = setup(t)
  const result = await service.refresh('fake')
  assert.deepEqual(
    result.models.map(item => item.levels),
    [[], [], []]
  )
})

test('a model that the agent refuses keeps its old levels and does not stop the refresh', async t => {
  const { service } = setup(t, {
    FAKE_LEVELS: 'low,high',
    FAKE_REFUSE_MODEL: 'm2'
  })
  const result = await service.refresh('fake')
  assert.equal(result.models[1]?.levels, null)
  assert.deepEqual(
    result.models[2]?.levels?.map(l => l.value),
    ['low', 'high']
  )
})

test('two refreshes of one agent share one probe session', async t => {
  const { service, probes } = setup(t, { FAKE_LEVELS: 'low' })
  const [a, b] = await Promise.all([
    service.refresh('fake'),
    service.refresh('fake')
  ])
  assert.deepEqual(a, b)
  assert.equal(probes.length, 1)
  // A later refresh starts a new probe.
  await service.refresh('fake')
  assert.equal(probes.length, 2)
})

test('a refresh of an unknown or stopped agent fails with a reason', async t => {
  const { service, registry } = setup(t)
  await assert.rejects(service.refresh('nope'), {
    code: 'GHT_AGENT_PRESET_NOT_FOUND'
  })
  const broken = createSessionRegistry({
    presets: [
      {
        ...preset(),
        command: process.execPath,
        args: ['-e', 'process.exit(3)']
      }
    ],
    repositoryPath: process.cwd()
  })
  t.after(() => broken.closeAll())
  await assert.rejects(broken.openProbe('fake'), { code: 'GHT_AGENT_SESSION' })
  assert.equal(registry.list().length, 0, 'a probe takes no chat slot')
})

test('a running session feeds the cache without a refresh', async t => {
  const { service, registry } = setup(t, { FAKE_LEVELS: 'low,high' })
  const session = registry.create('fake', null)
  while (session.status === 'starting') {
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  const models = service.get('fake').models
  assert.deepEqual(
    models.map(item => item.value),
    ['m1', 'm2', 'm3']
  )
  assert.deepEqual(
    models[0]?.levels?.map(l => l.value),
    ['low', 'high']
  )
  assert.equal(models[1]?.levels, null)
})
