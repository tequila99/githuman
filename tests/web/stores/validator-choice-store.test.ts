import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useAgentStore } from '@/stores/agent-store'
import { useValidatorChoiceStore } from '@/stores/validator-choice-store'

const originalFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = originalFetch
})

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

test('the list is read at once and after every artifact-actions signal', async () => {
  setActivePinia(createPinia())
  let reads = 0
  globalThis.fetch = async () => {
    reads++
    return json([{ id: `r${reads}` }])
  }
  const agent = useAgentStore()
  agent.enabled = true
  const store = useValidatorChoiceStore()
  // The watcher starts the first read when the store is created.
  assert.equal(reads, 1)
  await store.load()
  const before = reads
  agent.artifactActionsVersion++
  await nextTick()
  await store.load()
  assert.equal(reads > before, true)
  assert.equal(store.requests.length, 1)
})

test('the list is not read while the server offers no agents', async () => {
  setActivePinia(createPinia())
  let reads = 0
  globalThis.fetch = async () => {
    reads++
    return json([{ id: 'r' }])
  }
  const agent = useAgentStore()
  const store = useValidatorChoiceStore()
  agent.artifactActionsVersion++
  await nextTick()
  assert.equal(reads, 0)
  agent.enabled = true
  await nextTick()
  await store.load()
  assert.equal(store.requests.length, 1)
  agent.enabled = false
  await nextTick()
  assert.deepEqual(store.requests, [])
})

test('a decision is sent once and the list is read again, also after a refusal', async () => {
  setActivePinia(createPinia())
  const calls: string[] = []
  let refuse = false
  globalThis.fetch = async (input: unknown, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${String(input)}`)
    return init?.method === 'POST' && refuse
      ? json({ message: 'Already decided' }, 409)
      : json([])
  }
  const store = useValidatorChoiceStore()
  await store.load()
  calls.length = 0
  await store.decide('a', null)
  assert.deepEqual(calls, [
    'POST /api/artifact-validator-choices/a',
    'GET /api/artifact-validator-choices'
  ])
  refuse = true
  calls.length = 0
  await assert.rejects(store.decide('a', null))
  assert.deepEqual(calls, [
    'POST /api/artifact-validator-choices/a',
    'GET /api/artifact-validator-choices'
  ])
})
