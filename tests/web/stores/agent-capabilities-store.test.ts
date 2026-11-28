import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import type { AgentCapabilities } from '@/api/types'
import { useAgentCapabilitiesStore } from '@/stores/agent-capabilities-store'

function capabilities(...models: string[]): AgentCapabilities {
  return {
    presetId: 'pi',
    updatedAt: models.length ? '2026-11-28T00:00:00.000Z' : null,
    models: models.map(value => ({ value, name: value, levels: null }))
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

test('load reads the cached lists and a failed read keeps the old ones', async () => {
  let fail = false
  globalThis.fetch = async () =>
    fail
      ? json({ statusCode: 500, message: 'down' }, 500)
      : json(capabilities('m1'))
  const store = useAgentCapabilitiesStore()
  await store.load('pi')
  assert.equal(store.entry('pi').data?.models.length, 1)
  assert.equal(store.entry('pi').loading, false)
  fail = true
  await store.load('pi')
  assert.equal(store.entry('pi').error, 'down')
  assert.equal(store.entry('pi').data?.models.length, 1)
})

test('refresh posts to the refresh route and replaces the lists', async () => {
  const calls: { method: string; url: string }[] = []
  globalThis.fetch = async (input, init) => {
    calls.push({
      method: init?.method ?? 'GET',
      url: typeof input === 'string' ? input : ''
    })
    return json(capabilities('m1', 'm2'))
  }
  const store = useAgentCapabilitiesStore()
  const result = await store.refresh('pi')
  assert.equal(result?.models.length, 2)
  assert.deepEqual(calls, [
    { method: 'POST', url: '/api/agent/presets/pi/capabilities/refresh' }
  ])
  assert.equal(store.entry('pi').refreshing, false)
})

test('a failed refresh keeps the lists, shows the reason and allows a retry', async () => {
  let fail = true
  globalThis.fetch = async (_input, init) =>
    init?.method === 'POST'
      ? fail
        ? json({ statusCode: 502, message: 'agent stopped' }, 502)
        : json(capabilities('m9'))
      : json(capabilities('m1'))
  const store = useAgentCapabilitiesStore()
  await store.load('pi')
  assert.equal(await store.refresh('pi'), null)
  assert.equal(store.entry('pi').error, 'agent stopped')
  assert.equal(store.entry('pi').data?.models[0]?.value, 'm1')
  assert.equal(store.entry('pi').refreshing, false)
  fail = false
  assert.equal((await store.refresh('pi'))?.models[0]?.value, 'm9')
  assert.equal(store.entry('pi').error, null)
})

test('a second refresh while one runs starts nothing', async () => {
  let posts = 0
  const gate = Promise.withResolvers<void>()
  globalThis.fetch = async () => {
    posts += 1
    await gate.promise
    return json(capabilities('m1'))
  }
  const store = useAgentCapabilitiesStore()
  const first = store.refresh('pi')
  assert.equal(await store.refresh('pi'), null)
  gate.resolve()
  await first
  assert.equal(posts, 1)
})
