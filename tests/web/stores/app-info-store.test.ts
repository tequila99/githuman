import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { setActivePinia, createPinia } from 'pinia'
import { useAppInfoStore } from '@/stores/app-info-store'

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init
  })
}

let originalFetch: typeof fetch

beforeEach(() => {
  setActivePinia(createPinia())
  originalFetch = globalThis.fetch
})

afterEach(() => {
  globalThis.fetch = originalFetch
})

test('fetchInfo populates version from the API', async () => {
  globalThis.fetch = async () => jsonResponse({ version: '1.2.3' })

  const store = useAppInfoStore()
  await store.fetchInfo()

  assert.equal(store.version, '1.2.3')
  assert.equal(store.loading, false)
  assert.equal(store.error, null)
})

test('fetchInfo leaves version null and records the error on failure', async () => {
  globalThis.fetch = async () => new Response('nope', { status: 500 })

  const store = useAppInfoStore()
  await store.fetchInfo()

  assert.equal(store.version, null)
  assert.notEqual(store.error, null)
  assert.equal(store.loading, false)
})

test('fetchInfo records the repository mode and reason', async () => {
  globalThis.fetch = async () =>
    jsonResponse({
      version: '1.2.3',
      repository: { available: false, reason: 'git_error' }
    })

  const store = useAppInfoStore()
  assert.equal(store.repositoryAvailable, true)
  await store.fetchInfo()

  assert.equal(store.repositoryAvailable, false)
  assert.equal(store.repositoryReason, 'git_error')
})

test('ready joins the load in flight', async () => {
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    return jsonResponse({
      version: '1',
      repository: { available: true, reason: null }
    })
  }

  const store = useAppInfoStore()
  const first = store.fetchInfo()
  await store.ready()
  await first

  assert.equal(calls, 1)
})

test('ready waits for the first answer only once', async () => {
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    return jsonResponse({
      version: '1',
      repository: { available: true, reason: null }
    })
  }

  const store = useAppInfoStore()
  await store.ready()
  await store.ready()

  assert.equal(calls, 1)
})
