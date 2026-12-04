import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createTempGitRepo } from '../helpers/git-fixture.ts'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import { buildApp } from '../../../src/server/app.ts'
import type {
  AgentPreset,
  AgentSessionInfo
} from '../../../src/shared/agents/types.ts'
import type { AgentTemplate } from '../../../src/shared/agent-templates/types.ts'

const FAKE_AGENT = join(import.meta.dirname, '../fixtures/fake-acp-agent.ts')

const PRESET: AgentPreset = {
  id: 'fake',
  title: 'Fake',
  command: process.execPath,
  args: [FAKE_AGENT],
  autoApprovesEdits: false,
  env: { FAKE_LEVELS: 'low,medium,high' }
}

async function setup(t: TestContext, env: Record<string, string> = {}) {
  const fixture = await createTempGitRepo()
  t.after(fixture.cleanup)
  const app = buildApp({
    repositoryPath: fixture.dir,
    db: createTestDatabase(),
    agentPresets: [{ ...PRESET, env: { ...PRESET.env, ...env } }]
  })
  t.after(async () => {
    await app.close()
  })
  const address = await app.listen({ port: 0, host: '127.0.0.1' })

  async function send(method: string, path: string, body?: unknown) {
    const res = await fetch(new URL(path, address), {
      method,
      // Fastify refuses an empty body that claims to be JSON.
      ...(body === undefined
        ? {}
        : {
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body)
          })
    })
    const text = await res.text()
    return {
      status: res.status,
      body: text ? (JSON.parse(text) as Record<string, unknown>) : null
    }
  }

  async function createTemplate(
    name: string,
    modelId = 'm2',
    level: string | null = 'high'
  ) {
    const res = await send('POST', '/api/agent/templates', {
      name,
      presetId: 'fake',
      modelId,
      level
    })
    assert.equal(res.status, 201)
    return res.body as unknown as AgentTemplate
  }

  async function settle(id: string): Promise<AgentSessionInfo> {
    const deadline = Date.now() + 10_000
    for (;;) {
      const res = await send('GET', `/api/agent/sessions/${id}`)
      const info = res.body as unknown as AgentSessionInfo
      if (info.status !== 'starting') {
        return info
      }
      assert.ok(Date.now() < deadline, 'session did not leave "starting"')
      await sleep(20)
    }
  }

  return { app, send, createTemplate, settle }
}

test('templates are created, listed, changed and deleted with the full response body', async t => {
  const { send, createTemplate } = await setup(t)
  const created = await createTemplate('  Review ')
  assert.deepEqual(Object.keys(created).sort(), [
    'createdAt',
    'id',
    'isDefaultValidator',
    'level',
    'modelId',
    'name',
    'presetId',
    'revision',
    'roles',
    'updatedAt'
  ])
  assert.deepEqual(created.roles, [])
  assert.equal(created.name, 'Review')
  assert.equal(created.revision, 1)

  assert.deepEqual((await send('GET', '/api/agent/templates')).body, [created])

  const changed = await send('PUT', `/api/agent/templates/${created.id}`, {
    name: 'Review',
    presetId: 'fake',
    modelId: 'm3',
    level: 'low',
    expectedRevision: 1
  })
  assert.equal(changed.status, 200)
  assert.equal(changed.body?.revision, 2)
  assert.equal(changed.body?.modelId, 'm3')

  const stale = await send(
    'DELETE',
    `/api/agent/templates/${created.id}?expectedRevision=1`
  )
  assert.equal(stale.status, 409)
  assert.equal(stale.body?.code, 'GHT_AGENT_TEMPLATE_REVISION')

  const removed = await send(
    'DELETE',
    `/api/agent/templates/${created.id}?expectedRevision=2`
  )
  assert.equal(removed.status, 204)
  assert.deepEqual((await send('GET', '/api/agent/templates')).body, [])
})

test('a name in another case is refused with a name error, a deleted name is free', async t => {
  const { send, createTemplate } = await setup(t)
  const first = await createTemplate('Review')
  const clash = await send('POST', '/api/agent/templates', {
    name: 'REVIEW',
    presetId: 'fake',
    modelId: 'm1',
    level: 'low'
  })
  assert.equal(clash.status, 409)
  assert.equal(clash.body?.code, 'GHT_AGENT_TEMPLATE_NAME_TAKEN')
  await send('DELETE', `/api/agent/templates/${first.id}?expectedRevision=1`)
  await createTemplate('REVIEW')
})

test('bad bodies are refused', async t => {
  const { send } = await setup(t)
  const base = { name: 'One', presetId: 'fake', modelId: 'm1', level: 'low' }
  for (const body of [
    { ...base, name: '' },
    { ...base, modelId: 'x'.repeat(201) },
    { ...base, presetId: 'unknown' },
    { ...base, roles: ['UNKNOWN'] },
    { ...base, roles: ['DEFAULT_VALIDATOR', 'DEFAULT_VALIDATOR'] }
  ]) {
    assert.equal((await send('POST', '/api/agent/templates', body)).status, 400)
  }
})

test('a bad body names the failing field', async t => {
  const { send } = await setup(t)
  const res = await send('POST', '/api/agent/templates', {
    name: '',
    presetId: 'fake',
    modelId: 'm1',
    level: 'low'
  })
  assert.equal(res.status, 400)
  assert.equal(res.body?.code, 'GHT_AGENT_TEMPLATE_INVALID')
  assert.match(JSON.stringify(res.body), /name/)
})

test('a request from a foreign host is refused', async t => {
  const { app } = await setup(t)
  const res = await app.inject({
    method: 'GET',
    url: '/api/agent/templates',
    headers: { host: 'evil.example' }
  })
  assert.equal(res.statusCode, 403)
})

test('a chat from a template starts with the confirmed model and level', async t => {
  const { send, createTemplate, settle } = await setup(t)
  const template = await createTemplate('Strict', 'm2', 'medium')
  const res = await send('POST', '/api/agent/sessions', {
    templateId: template.id,
    templateRevision: 1,
    name: 'My chat'
  })
  assert.equal(res.status, 201)
  const info = await settle(res.body?.id as string)
  assert.equal(info.status, 'ready')
  assert.equal(info.name, 'My chat')
  assert.equal(info.presetId, 'fake')

  // An edit after the start changes nothing for the running chat.
  await send('PUT', `/api/agent/templates/${template.id}`, {
    name: 'Strict',
    presetId: 'fake',
    modelId: 'm1',
    level: 'low',
    expectedRevision: 1
  })
  assert.equal((await settle(info.id)).status, 'ready')
})

test('a chat start from a template names the reason when the model is gone', async t => {
  const { send, createTemplate, settle } = await setup(t)
  const template = await createTemplate('Old', 'retired-model', 'high')
  const res = await send('POST', '/api/agent/sessions', {
    templateId: template.id,
    templateRevision: 1
  })
  assert.equal(res.status, 201)
  const info = await settle(res.body?.id as string)
  assert.equal(info.status, 'closed')
  assert.match(info.error ?? '', /model_missing/)
})

test('a chat start refuses a mixed, stale or deleted choice', async t => {
  const { send, createTemplate } = await setup(t)
  const template = await createTemplate('One')
  const start = (body: Record<string, unknown>) =>
    send('POST', '/api/agent/sessions', body)

  assert.equal((await start({})).status, 400)
  assert.equal(
    (
      await start({
        presetId: 'fake',
        templateId: template.id,
        templateRevision: 1
      })
    ).status,
    400
  )
  assert.equal((await start({ templateId: template.id })).status, 400)
  assert.equal(
    (await start({ presetId: 'fake', templateRevision: 1 })).status,
    400
  )
  const stale = await start({ templateId: template.id, templateRevision: 7 })
  assert.equal(stale.status, 409)
  assert.equal(stale.body?.code, 'GHT_AGENT_TEMPLATE_REVISION')

  await send('DELETE', `/api/agent/templates/${template.id}?expectedRevision=1`)
  const gone = await start({ templateId: template.id, templateRevision: 1 })
  assert.equal(gone.status, 404)
  assert.equal(gone.body?.code, 'GHT_AGENT_TEMPLATE_NOT_FOUND')
})

test('a manual start with a preset keeps working', async t => {
  const { send, settle } = await setup(t)
  const res = await send('POST', '/api/agent/sessions', { presetId: 'fake' })
  assert.equal(res.status, 201)
  assert.equal((await settle(res.body?.id as string)).status, 'ready')
})

test('capabilities are empty until an agent showed them, then a refresh lists models and levels', async t => {
  const { send } = await setup(t)
  const empty = await send('GET', '/api/agent/presets/fake/capabilities')
  assert.equal(empty.status, 200)
  assert.deepEqual(empty.body, {
    presetId: 'fake',
    updatedAt: null,
    models: []
  })

  const refreshed = await send(
    'POST',
    '/api/agent/presets/fake/capabilities/refresh'
  )
  assert.equal(refreshed.status, 200)
  assert.equal(typeof refreshed.body?.updatedAt, 'string')
  const models = refreshed.body?.models as {
    value: string
    name: string
    levels: { value: string; name: string }[]
  }[]
  assert.deepEqual(
    models.map(item => item.value),
    ['m1', 'm2', 'm3']
  )
  assert.deepEqual(
    models[0]?.levels.map(item => item.value),
    ['low', 'medium', 'high']
  )
  assert.deepEqual(Object.keys(models[0] ?? {}).sort(), [
    'levels',
    'name',
    'value'
  ])
  assert.deepEqual(
    (await send('GET', '/api/agent/presets/fake/capabilities')).body,
    refreshed.body
  )
})

test('a chat session fills the capabilities that the form reads', async t => {
  const { send, settle } = await setup(t)
  const created = await send('POST', '/api/agent/sessions', {
    presetId: 'fake'
  })
  await settle(created.body?.id as string)
  const res = await send('GET', '/api/agent/presets/fake/capabilities')
  const models = res.body?.models as { value: string; levels: unknown }[]
  assert.equal(models.length, 3)
  assert.notEqual(models[0]?.levels, null)
  assert.equal(models[1]?.levels, null)
})

test('capabilities of an unknown agent are not found', async t => {
  const { send } = await setup(t)
  assert.equal(
    (await send('GET', '/api/agent/presets/nope/capabilities')).status,
    404
  )
  assert.equal(
    (await send('POST', '/api/agent/presets/nope/capabilities/refresh')).status,
    404
  )
})

test('the legacy flag and role list round-trip through create, list, update and delete', async t => {
  const { send, createTemplate } = await setup(t)
  const first = await send('POST', '/api/agent/templates', {
    name: 'Default',
    presetId: 'fake',
    modelId: 'm2',
    level: 'high',
    isDefaultValidator: true
  })
  assert.equal(first.status, 201)
  assert.equal(first.body?.isDefaultValidator, true)
  const second = await createTemplate('Other')
  const selected = await send('PUT', `/api/agent/templates/${second.id}`, {
    name: 'Other',
    presetId: 'fake',
    modelId: 'm2',
    level: 'high',
    expectedRevision: 1,
    roles: ['DEFAULT_VALIDATOR']
  })
  assert.equal(selected.status, 200)
  assert.equal(selected.body?.isDefaultValidator, true)
  assert.deepEqual(selected.body?.roles, ['DEFAULT_VALIDATOR'])
  const list = (await send('GET', '/api/agent/templates'))
    .body as unknown as AgentTemplate[]
  assert.equal(list.filter(item => item.isDefaultValidator).length, 1)
  assert.equal(
    list.find(item => item.id === first.body?.id)?.isDefaultValidator,
    false
  )
  const removed = await send(
    'DELETE',
    `/api/agent/templates/${second.id}?expectedRevision=2`
  )
  assert.equal(removed.status, 204)
  const remaining = (await send('GET', '/api/agent/templates'))
    .body as unknown as AgentTemplate[]
  assert.equal(
    remaining.some(item => item.isDefaultValidator),
    false
  )
})

test('explicit null survives HTTP create/update/list and starts a model without levels', async t => {
  const { send, createTemplate, settle } = await setup(t, {
    FAKE_NO_LEVEL_M2: '1'
  })
  const template = await createTemplate('No level', 'm2', null)
  assert.equal(template.level, null)
  assert.deepEqual((await send('GET', '/api/agent/templates')).body, [template])
  const changed = await send('PUT', `/api/agent/templates/${template.id}`, {
    name: template.name,
    presetId: 'fake',
    modelId: 'm2',
    level: null,
    roles: ['DEFAULT_VALIDATOR'],
    expectedRevision: 1
  })
  assert.equal(changed.status, 200)
  assert.equal(changed.body?.level, null)
  assert.equal(changed.body?.revision, 2)
  assert.equal(changed.body?.isDefaultValidator, true)
  const started = await send('POST', '/api/agent/sessions', {
    templateId: template.id,
    templateRevision: 2
  })
  assert.equal(started.status, 201)
  const info = await settle(started.body?.id as string)
  assert.equal(info.status, 'ready', info.error ?? '')
  assert.equal(
    (
      await send('PUT', `/api/agent/templates/${template.id}`, {
        name: template.name,
        presetId: 'fake',
        modelId: 'm2',
        level: null,
        expectedRevision: 1
      })
    ).status,
    409
  )
})

test('a template can own both roles, and each role has one owner', async t => {
  const { send, createTemplate } = await setup(t)
  const first = await createTemplate('Both')
  const saved = await send('PUT', `/api/agent/templates/${first.id}`, {
    name: 'Both',
    presetId: 'fake',
    modelId: 'm2',
    level: 'high',
    roles: ['DEFAULT_VALIDATOR', 'DEFAULT_LIBRARIAN'],
    expectedRevision: first.revision
  })
  assert.equal(saved.status, 200)
  assert.deepEqual((saved.body as unknown as AgentTemplate).roles.sort(), [
    'DEFAULT_LIBRARIAN',
    'DEFAULT_VALIDATOR'
  ])
  const second = await createTemplate('Second')
  const moved = await send('PUT', `/api/agent/templates/${second.id}`, {
    name: 'Second',
    presetId: 'fake',
    modelId: 'm2',
    level: 'high',
    roles: ['DEFAULT_LIBRARIAN'],
    expectedRevision: second.revision
  })
  assert.equal(moved.status, 200)
  const list = (await send('GET', '/api/agent/templates'))
    .body as unknown as AgentTemplate[]
  assert.deepEqual(list.find(item => item.id === first.id)?.roles, [
    'DEFAULT_VALIDATOR'
  ])
  assert.deepEqual(list.find(item => item.id === second.id)?.roles, [
    'DEFAULT_LIBRARIAN'
  ])
  assert.deepEqual(
    list.filter(item => item.isDefaultValidator).map(item => item.id),
    [first.id]
  )
})

test('null is explicit: missing, blank and coerced levels are rejected on create and update', async t => {
  const { send, createTemplate } = await setup(t)
  const saved = await createTemplate('Existing')
  for (const fields of [
    {},
    ...['', '   ', false, 0].map(level => ({ level }))
  ]) {
    const input = {
      name: 'Invalid',
      presetId: 'fake',
      modelId: 'm1',
      ...fields
    }
    assert.equal(
      (await send('POST', '/api/agent/templates', input)).status,
      400
    )
    assert.equal(
      (
        await send('PUT', `/api/agent/templates/${saved.id}`, {
          ...input,
          expectedRevision: 1
        })
      ).status,
      400
    )
  }
  assert.deepEqual((await send('GET', '/api/agent/templates')).body, [saved])
})
