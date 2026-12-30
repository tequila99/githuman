import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { setActivePinia, createPinia } from 'pinia'
import { useAgentLimitsStore } from '@/stores/agent-limits-store'
import type { AgentLimits } from '@/api/types'

const LIMITS: AgentLimits = {
  presetId: 'codex',
  title: 'Codex',
  state: 'available',
  reached: true,
  windows: [],
  checkedAt: null
}

let originalFetch: typeof fetch

beforeEach(() => {
  setActivePinia(createPinia())
  originalFetch = globalThis.fetch
})
afterEach(() => {
  globalThis.fetch = originalFetch
})

test('refresh loads the limits and counts the reached ones', async () => {
  globalThis.fetch = async path => {
    assert.equal(path, '/api/agent/limits')
    return Response.json([
      LIMITS,
      { ...LIMITS, presetId: 'claude', reached: false }
    ])
  }
  const store = useAgentLimitsStore()
  await store.refresh()
  assert.equal(store.agents.length, 2)
  assert.equal(store.reachedCount, 1)
  assert.equal(store.error, null)
})

test('a failed refresh reports the error and drops the old limits', async () => {
  globalThis.fetch = async () => Response.json([LIMITS])
  const store = useAgentLimitsStore()
  await store.refresh()
  assert.equal(store.agents.length, 1)
  globalThis.fetch = async () =>
    Response.json({ message: 'down' }, { status: 500 })
  await store.refresh()
  assert.deepEqual(store.agents, [])
  assert.match(store.error ?? '', /down/)
})
