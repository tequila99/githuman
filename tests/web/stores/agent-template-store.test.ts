import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import type { AgentTemplate } from '@/api/types'
import { useAgentTemplateStore } from '@/stores/agent-template-store'

function template(id: string, revision = 1, name = id): AgentTemplate {
  return {
    id,
    revision,
    name,
    presetId: 'pi',
    modelId: 'anthropic/claude',
    level: 'high',
    roles: [],
    isDefaultValidator: false,
    createdAt: '2026-11-27T00:00:00.000Z',
    updatedAt: '2026-11-27T00:00:00.000Z'
  }
}
function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status })
}

let savedFetch: typeof fetch
beforeEach(() => {
  savedFetch = globalThis.fetch
  setActivePinia(createPinia())
})
afterEach(() => {
  globalThis.fetch = savedFetch
})

test('load reads the list and a failed read keeps the last list with the reason', async () => {
  let fail = false
  globalThis.fetch = async () =>
    fail
      ? json({ statusCode: 500, message: 'down' }, 500)
      : json([template('a')])
  const store = useAgentTemplateStore()
  await store.load()
  assert.deepEqual(
    store.templates.map(item => item.id),
    ['a']
  )
  assert.equal(store.loaded, true)
  fail = true
  await store.load()
  assert.equal(store.templates.length, 1)
  assert.equal(store.error, 'down')
})

test('create, update and remove keep the list in step with the server', async () => {
  const calls: { method: string; url: string; body: unknown }[] = []
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : ''
    const method = init?.method ?? 'GET'
    calls.push({
      method,
      url,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    })
    if (method === 'POST') return json(template('a'), 201)
    if (method === 'PUT') return json(template('a', 2, 'renamed'))
    return new Response(null, { status: 204 })
  }
  const store = useAgentTemplateStore()
  const input = {
    name: 'a',
    presetId: 'pi',
    modelId: 'anthropic/claude',
    level: 'high'
  }
  await store.create(input)
  assert.equal(store.byId('a')?.revision, 1)

  await store.update('a', 1, { ...input, name: 'renamed' })
  assert.equal(store.byId('a')?.name, 'renamed')
  assert.deepEqual(calls[1]?.body, {
    ...input,
    name: 'renamed',
    expectedRevision: 1
  })

  await store.remove('a', 2)
  assert.equal(store.byId('a'), null)
  assert.equal(calls[2]?.method, 'DELETE')
  assert.match(calls[2]?.url ?? '', /\/a\?expectedRevision=2$/)
})

test('a refused change leaves the list as it was', async () => {
  globalThis.fetch = async (_input, init) =>
    // apiGet sends no method.
    init?.method === undefined
      ? json([template('a')])
      : json({ statusCode: 409, message: 'changed' }, 409)
  const store = useAgentTemplateStore()
  await store.load()
  await assert.rejects(() => store.remove('a', 1), /changed/)
  assert.equal(store.templates.length, 1)
})

test('an older list read does not erase a template that a create added', async () => {
  const releaseList: { run: () => void } = { run: () => {} }
  let listCalls = 0
  globalThis.fetch = async (_input, init) => {
    if (init?.method === 'POST') {
      return json(template('new'), 201)
    }
    listCalls += 1
    if (listCalls === 1) {
      // The first read answers late with a snapshot from before the create.
      await new Promise<void>(resolve => {
        releaseList.run = resolve
      })
      return json([])
    }
    return json([template('new')])
  }
  const store = useAgentTemplateStore()
  const reading = store.load()
  await store.create({
    name: 'new',
    presetId: 'pi',
    modelId: 'anthropic/claude',
    level: 'high'
  })
  releaseList.run()
  await reading
  assert.equal(store.byId('new')?.id, 'new')
})

test('saving a new default refreshes the flag and revision of the previous default', async () => {
  const previous = {
    ...template('old'),
    roles: ['DEFAULT_VALIDATOR'] as AgentTemplate['roles'],
    isDefaultValidator: true
  }
  const selected = {
    ...template('new', 2),
    roles: ['DEFAULT_VALIDATOR'] as AgentTemplate['roles'],
    isDefaultValidator: true
  }
  globalThis.fetch = async (_input, init) =>
    json(
      init?.method === 'PUT'
        ? selected
        : [
            { ...previous, roles: [], isDefaultValidator: false, revision: 2 },
            selected
          ]
    )
  const store = useAgentTemplateStore()
  store.templates = [previous, template('new')]
  await store.update('new', 1, {
    name: 'new',
    presetId: 'pi',
    modelId: 'anthropic/claude',
    level: 'high',
    isDefaultValidator: true
  })
  assert.equal(store.byId('old')?.isDefaultValidator, false)
  assert.equal(store.byId('old')?.revision, 2)
  assert.equal(store.byId('new')?.isDefaultValidator, true)
})

test('a failed list refresh cannot restore the former default after a successful update', async () => {
  const selected = {
    ...template('new', 2),
    roles: ['DEFAULT_VALIDATOR'] as AgentTemplate['roles'],
    isDefaultValidator: true
  }
  globalThis.fetch = async (_input, init) =>
    init?.method === 'PUT' ? json(selected) : json({ message: 'offline' }, 500)
  const store = useAgentTemplateStore()
  store.templates = [
    {
      ...template('old'),
      roles: ['DEFAULT_VALIDATOR'] as AgentTemplate['roles'],
      isDefaultValidator: true
    },
    template('new')
  ]
  await store.update('new', 1, {
    name: 'new',
    presetId: 'pi',
    modelId: 'anthropic/claude',
    level: 'high',
    isDefaultValidator: true
  })
  assert.equal(store.byId('old')?.isDefaultValidator, false)
  assert.equal(store.byId('new')?.isDefaultValidator, true)
  assert.equal(store.error, 'offline')
})

test('deleting the default validator with a replacement moves the flag', async () => {
  const calls: string[] = []
  globalThis.fetch = async (input, init) => {
    const method = init?.method ?? 'GET'
    calls.push(`${method} ${typeof input === 'string' ? input : ''}`)
    if (method === 'DELETE') return new Response(null, { status: 204 })
    return json([
      {
        ...template('b', 3),
        roles: ['DEFAULT_VALIDATOR'] as AgentTemplate['roles'],
        isDefaultValidator: true
      }
    ])
  }
  const store = useAgentTemplateStore()
  store.templates = [
    {
      ...template('a', 2),
      roles: ['DEFAULT_VALIDATOR'] as AgentTemplate['roles'],
      isDefaultValidator: true
    },
    template('b', 2)
  ]
  await store.remove('a', 2, template('b', 2))
  assert.match(
    calls[0] ?? '',
    /DELETE .*\/a\?expectedRevision=2&replacementId=b&replacementRevision=2$/
  )
  assert.deepEqual(
    store.templates.map(item => [
      item.id,
      item.revision,
      item.isDefaultValidator
    ]),
    [['b', 3, true]]
  )
})
