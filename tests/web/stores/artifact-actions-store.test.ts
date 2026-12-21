import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import {
  createArtifactActions,
  useArtifactActionsStore
} from '@/stores/artifact-actions-store'
import type { ArtifactActionInspection } from '@/api/types'

let savedFetch: typeof fetch
beforeEach(() => {
  savedFetch = globalThis.fetch
})
afterEach(() => {
  globalThis.fetch = savedFetch
})
function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') {
    return input
  }
  return input instanceof URL ? input.href : input.url
}
function inspection(): ArtifactActionInspection {
  return {
    storeId: 'store',
    pending: {
      id: 'pending',
      sessionId: 'user:local',
      expiresAt: Date.now() + 60000,
      action: {
        kind: 'lifecycle',
        changeSetId: 'proposal',
        version: 2,
        validationId: 'validation'
      },
      actionDigest: 'action',
      manifestDigest: 'manifest'
    },
    phase: 'pending',
    canExecute: true,
    ready: true,
    problem: null,
    proposal: null,
    validation: null,
    preview: null,
    authorizationId: null
  }
}
function serve(
  value: ArtifactActionInspection,
  writes: { url: string; body: unknown }[] = []
) {
  globalThis.fetch = async (input, init) => {
    assert.equal(typeof input, 'string')
    const url = input as string
    if (init?.method === 'POST') {
      writes.push({
        url,
        body: JSON.parse(typeof init.body === 'string' ? init.body : '')
      })
      return new Response('{}')
    }
    return new Response(
      JSON.stringify(
        url === '/api/artifact-actions'
          ? { storeId: 'store', items: [value.pending] }
          : value
      )
    )
  }
}
test('approval requires explicit confirmation of a current unexpired scope', async () => {
  const value = inspection()
  const writes: { url: string; body: unknown }[] = []
  serve(value, writes)
  const model = createArtifactActions('store')
  await model.select('pending')
  await assert.rejects(model.approve(), /explicitly/)
  model.state.confirmed = true
  value.pending.expiresAt = 0
  await model.refresh()
  model.state.confirmed = true
  await assert.rejects(model.approve(), /expired/)
  assert.equal(writes.length, 0)
})
test('agent-owned authorization cannot execute through the user UI', async () => {
  const value = {
    ...inspection(),
    phase: 'authorized' as const,
    canExecute: false
  }
  serve(value)
  const model = createArtifactActions('store')
  await model.select('pending')
  await assert.rejects(model.execute(), /requesting session/)
})
test('commit binds exact reviewed version, validation and grant', async () => {
  const value = {
    ...inspection(),
    phase: 'authorized' as const,
    authorizationId: 'grant'
  }
  const writes: { url: string; body: unknown }[] = []
  serve(value, writes)
  const model = createArtifactActions('store')
  await model.select('pending')
  await model.execute()
  assert.ok(writes[0])
  assert.equal(writes[0].url, '/api/artifact-change-sets/proposal/commit')
  assert.deepEqual(writes[0].body, {
    version: 2,
    validationId: 'validation',
    authorizationId: 'grant',
    requestId: (writes[0].body as { requestId: string }).requestId
  })
  assert.ok((writes[0].body as { requestId: string }).requestId)
})
test('a committed action reports the applied outcome even when the read-back fails', async () => {
  const value = {
    ...inspection(),
    phase: 'authorized' as const,
    authorizationId: 'grant'
  }
  serve(value)
  const model = createArtifactActions('store')
  await model.select('pending')
  const served = globalThis.fetch
  globalThis.fetch = async (input, init) =>
    init?.method === 'POST'
      ? new Response('{}')
      : new Response('{"message":"gone"}', { status: 404 })
  await model.execute()
  globalThis.fetch = served
  assert.equal(model.state.outcome, 'applied')
  assert.equal(model.state.unavailable, true)
})
test('lost approval response retains request identity for a deliberate retry', async () => {
  const value = inspection()
  const model = createArtifactActions('store')
  const requestIds: string[] = []
  globalThis.fetch = async (input, init) => {
    if (init?.method === 'POST') {
      requestIds.push(
        JSON.parse(typeof init.body === 'string' ? init.body : '')
          .sourceUserRequestId
      )
      throw new Error('Connection lost')
    }
    return new Response(
      JSON.stringify(
        input === '/api/artifact-actions'
          ? { storeId: 'store', items: [value.pending] }
          : value
      )
    )
  }
  await model.select('pending')
  model.state.confirmed = true
  await assert.rejects(model.approve(), /Connection lost/)
  assert.equal(model.state.confirmed, false)
  assert.equal(model.state.stale, true)
  await model.refresh()
  model.state.confirmed = true
  await assert.rejects(model.approve())
  assert.equal(requestIds.length, 2)
  assert.equal(requestIds[0], requestIds[1])
})
test('changed scope and foreign identity clear confirmation and block writes', async () => {
  const value = inspection()
  serve(value)
  const model = createArtifactActions('store')
  await model.select('pending')
  model.state.confirmed = true
  value.pending.actionDigest = 'changed'
  await model.refresh()
  assert.equal(model.state.confirmed, false)
  value.storeId = 'foreign'
  await model.refresh()
  assert.equal(model.state.stale, true)
  await assert.rejects(model.approve(), /stale/)
})
test('late inspection cannot restore a selection after teardown', async () => {
  let resolve!: (response: Response) => void
  globalThis.fetch = () =>
    new Promise<Response>(done => {
      resolve = done
    })
  const model = createArtifactActions('store')
  const reading = model.select('pending')
  model.stop()
  resolve(new Response(JSON.stringify(inspection())))
  await reading
  assert.equal(model.state.inspection, null)
  assert.equal(model.state.stale, true)
})

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status })
}
test('a failed read-back after a successful approve is not an approve failure', async () => {
  const value = inspection()
  let approved = false
  globalThis.fetch = async (input, init) => {
    if (init?.method === 'POST') {
      approved = true
      return json({})
    }
    if (approved) return json({ message: 'down' }, 500)
    return json(
      input === '/api/artifact-actions'
        ? { storeId: 'store', items: [value.pending] }
        : value
    )
  }
  const model = createArtifactActions('store')
  await model.select('pending')
  model.state.confirmed = true
  await model.approve()
  assert.equal(model.state.outcome, 'granted')
  assert.equal(model.state.error, null)
  assert.ok(model.state.refreshError)
  assert.equal(model.state.confirmed, false)
  assert.equal(model.state.busy, false)
})
test('the selected action stays visible after it leaves the pending list', async () => {
  const value = inspection()
  let approved = false
  globalThis.fetch = async (input, init) => {
    if (init?.method === 'POST') {
      approved = true
      return json({})
    }
    if (input === '/api/artifact-actions') {
      return json({ storeId: 'store', items: approved ? [] : [value.pending] })
    }
    return json(
      approved ? { ...value, phase: 'authorized', canExecute: false } : value
    )
  }
  const model = createArtifactActions('store')
  await model.list()
  await model.select('pending')
  model.state.confirmed = true
  await model.approve()
  assert.equal(model.state.items.length, 0)
  assert.equal(model.state.selectedId, 'pending')
  assert.equal(model.state.inspection?.phase, 'authorized')
})
test('revoke keeps the selection and reports the end result', async () => {
  const value = inspection()
  const writes: { url: string; body: unknown }[] = []
  globalThis.fetch = async (input, init) => {
    if (init?.method === 'DELETE') {
      writes.push({ url: typeof input === 'string' ? input : '', body: null })
      return json({ revoked: true })
    }
    return json(
      input === '/api/artifact-actions'
        ? { storeId: 'store', items: [] }
        : value
    )
  }
  const model = createArtifactActions('store')
  await model.select('pending')
  await model.revoke()
  assert.equal(writes.length, 1)
  assert.equal(model.state.selectedId, 'pending')
  assert.equal(model.state.outcome, 'revoked')
  assert.equal(model.state.inspection, null)
})
test('a missing action becomes unavailable instead of an empty success', async () => {
  globalThis.fetch = async () => json({ message: 'Not found' }, 404)
  const model = createArtifactActions('store')
  await model.select('gone')
  assert.equal(model.state.unavailable, true)
  assert.equal(model.state.inspection, null)
})
test('a late list from before stop cannot land after start', async () => {
  const waiting: ((response: Response) => void)[] = []
  globalThis.fetch = () =>
    new Promise<Response>(done => {
      waiting.push(done)
    })
  const model = createArtifactActions('store')
  const first = model.list()
  model.stop()
  void model.start()
  await Promise.resolve()
  waiting[0]?.(json({ storeId: 'store', items: [inspection().pending] }))
  await first
  assert.deepEqual(model.state.items, [])
})
test('expiry clears the confirmation without a server answer', async () => {
  let time = 1000
  const value = inspection()
  value.pending.expiresAt = 5000
  serve(value)
  const model = createArtifactActions('store', () => time)
  await model.select('pending')
  model.state.confirmed = true
  assert.equal(model.nextExpiry(), 5000)
  time = 5000
  model.expire()
  assert.equal(model.state.confirmed, false)
  assert.equal(model.state.expired, true)
  await assert.rejects(model.approve(), /stale|expired/)
})
test('the bootstrap takes the store identity from the server list', async () => {
  setActivePinia(createPinia())
  globalThis.fetch = async () =>
    json({ storeId: 'server-store', items: [inspection().pending] })
  const store = useArtifactActionsStore()
  await store.bootstrap()
  assert.ok(store.model)
  assert.equal(store.model.state.items.length, 1)
  const first = store.model
  globalThis.fetch = async () => json({ storeId: 'other', items: [] })
  await store.bootstrap()
  assert.notEqual(store.model, first)
  assert.equal(first.state.stale, true)
})
test('a failed bootstrap reports an error and can retry', async () => {
  setActivePinia(createPinia())
  globalThis.fetch = async () => json({ message: 'down' }, 500)
  const store = useArtifactActionsStore()
  await store.bootstrap()
  assert.ok(store.error)
  assert.equal(store.model, null)
  globalThis.fetch = async () => json({ storeId: 's', items: [] })
  await store.bootstrap()
  assert.equal(store.error, null)
  assert.ok(store.model)
})

test('nextExpiry skips expiries in the past', async () => {
  const value = inspection()
  value.pending.expiresAt = 900
  serve(value)
  const model = createArtifactActions('store', () => 1000)
  await model.select('pending')
  assert.equal(model.nextExpiry(), null)
})

test('a revoked or expired event removes the request without a read', async () => {
  const value = inspection()
  serve(value)
  const model = createArtifactActions('store')
  await model.list()
  await model.select('pending')
  assert.equal(model.state.items.length, 1)
  const calls: string[] = []
  globalThis.fetch = async input => {
    calls.push(urlOf(input))
    return new Response('{}')
  }
  model.applyLifecycle('other', 'revoked')
  assert.equal(model.state.items.length, 1)
  model.applyLifecycle('pending', 'expired')
  assert.equal(model.state.items.length, 0)
  assert.equal(model.state.expired, true)
  assert.equal(model.state.stale, true)
  model.applyLifecycle('pending', 'revoked')
  assert.equal(model.state.unavailable, true)
  assert.deepEqual(calls, [])
})

test('an authorized event for a listed request rereads the queue', async () => {
  const value = inspection()
  serve(value)
  const model = createArtifactActions('store')
  await model.list()
  const calls: string[] = []
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    calls.push(urlOf(input))
    return original(input, init)
  }
  model.applyLifecycle('foreign', 'authorized')
  await model.list()
  assert.deepEqual(calls, ['/api/artifact-actions'])
  calls.length = 0
  model.applyLifecycle('pending', 'authorized')
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.ok(calls.includes('/api/artifact-actions'))
})

function chatInspection(
  id: string,
  digest = 'action'
): ArtifactActionInspection {
  const base = inspection()
  return {
    ...base,
    pending: {
      ...base.pending,
      id,
      sessionId: 'chat',
      actionDigest: digest
    }
  }
}
/** Serves several requests; every write is recorded. */
function serveMany(
  values: Map<string, ArtifactActionInspection>,
  writes: { url: string; method: string }[]
) {
  globalThis.fetch = async (input, init) => {
    const url = urlOf(input)
    if (init?.method) writes.push({ url, method: init.method })
    if (init?.method) return new Response('{}')
    if (url === '/api/artifact-actions') {
      return new Response(
        JSON.stringify({
          storeId: 'store',
          items: [...values.values()].map(item => item.pending)
        })
      )
    }
    const found = values.get(decodeURIComponent(url.split('/').pop() ?? ''))
    return found
      ? new Response(JSON.stringify(found))
      : new Response('{"message":"gone"}', { status: 404 })
  }
}
test('a decision on one request leaves the selection of the dialog alone', async () => {
  const values = new Map([
    ['a', chatInspection('a')],
    ['b', chatInspection('b')]
  ])
  const writes: { url: string; method: string }[] = []
  serveMany(values, writes)
  const model = createArtifactActions('store')
  await model.start()
  await model.select('b')
  model.confirm(true)
  await model.loadDetail('a')
  await model.decide('a', 'approve', model.details.a!.signature!)
  assert.equal(model.state.selectedId, 'b')
  assert.equal(model.state.confirmed, true)
  assert.equal(model.decisions.a?.kind, 'granted')
  assert.equal(model.decisions.a?.sessionId, 'chat')
  assert.equal(writes.filter(item => item.method === 'POST').length, 1)
})
test('a changed scope refuses the decision before any write', async () => {
  const values = new Map([['a', chatInspection('a')]])
  const writes: { url: string; method: string }[] = []
  serveMany(values, writes)
  const model = createArtifactActions('store')
  await model.start()
  await model.loadDetail('a')
  const shown = model.details.a!.signature!
  values.set('a', chatInspection('a', 'moved'))
  await assert.rejects(
    model.decide('a', 'approve', shown),
    /changed after it was shown/
  )
  assert.equal(writes.length, 0)
})
test('reject needs a pending phase and a revoke writes once', async () => {
  const original = chatInspection('a')
  const values = new Map([['a', original]])
  const writes: { url: string; method: string }[] = []
  serveMany(values, writes)
  const model = createArtifactActions('store')
  await model.start()
  await model.loadDetail('a')
  const shown = model.details.a!.signature!
  values.set('a', { ...original, phase: 'authorized' })
  await assert.rejects(model.decide('a', 'reject', shown), /stale, expired/)
  assert.equal(writes.length, 0)
  values.set('a', original)
  await model.decide('a', 'reject', shown)
  assert.deepEqual(
    writes.map(item => item.method),
    ['DELETE']
  )
  assert.equal(model.decisions.a?.kind, 'rejected')
})
test('a second approve while one runs writes once', async () => {
  const values = new Map([['a', chatInspection('a')]])
  const writes: { url: string; method: string }[] = []
  serveMany(values, writes)
  const model = createArtifactActions('store')
  await model.start()
  await model.loadDetail('a')
  const shown = model.details.a!.signature!
  await Promise.all([
    model.decide('a', 'approve', shown),
    model.decide('a', 'approve', shown)
  ])
  assert.equal(writes.filter(item => item.method === 'POST').length, 1)
})
test('details follow the list: a gone request drops its detail, a quiet refetch keeps it', async () => {
  const values = new Map([['a', chatInspection('a')]])
  const writes: { url: string; method: string }[] = []
  serveMany(values, writes)
  const model = createArtifactActions('store')
  await model.start()
  await model.loadDetail('a')
  const before = model.details.a
  await model.list()
  assert.equal(model.details.a, before)
  values.delete('a')
  await model.list()
  assert.equal(model.details.a, undefined)
})
test('an answer after stop is not stored and decisions expire by time', async () => {
  const values = new Map([['a', chatInspection('a')]])
  const writes: { url: string; method: string }[] = []
  serveMany(values, writes)
  let clock = 1000
  const model = createArtifactActions('store', () => clock)
  await model.start()
  const reading = model.loadDetail('a')
  model.stop()
  await reading
  assert.equal(model.details.a, undefined)
  await model.start()
  await model.loadDetail('a')
  await model.decide('a', 'reject', model.details.a!.signature!)
  assert.ok(model.nextDecisionEnd())
  clock += 60_000
  model.pruneDecisions()
  assert.equal(model.nextDecisionEnd(), null)
})
test('a chat card asks the layout to open a request', () => {
  setActivePinia(createPinia())
  const store = useArtifactActionsStore()
  store.requestOpen('a')
  const first = store.openRequest
  store.requestOpen('a')
  assert.equal(first?.id, 'a')
  assert.notEqual(store.openRequest?.nonce, first?.nonce)
})
test('a read that supersedes the decision read does not let a stale scope pass', async () => {
  const original = chatInspection('a')
  const values = new Map([['a', original]])
  const writes: { url: string; method: string }[] = []
  serveMany(values, writes)
  const model = createArtifactActions('store')
  await model.start()
  model.watchDetail('a')
  await model.loadDetail('a')
  const shown = model.details.a!.signature!
  values.set('a', chatInspection('a', 'moved'))
  const deciding = model.decide('a', 'approve', shown)
  void model.loadDetail('a')
  await assert.rejects(deciding, /changed after it was shown/)
  assert.equal(writes.length, 0)
})
test('a failed reread keeps the last scope and the next watcher reads again', async () => {
  const values = new Map([['a', chatInspection('a')]])
  serveMany(values, [])
  const model = createArtifactActions('store')
  await model.start()
  await model.loadDetail('a')
  const served = globalThis.fetch
  globalThis.fetch = async () =>
    new Response('{"message":"down"}', { status: 500 })
  await model.loadDetail('a')
  assert.ok(model.details.a?.inspection)
  assert.ok(model.details.a?.error)
  globalThis.fetch = served
  model.watchDetail('a')
  await model.loadDetail('a')
  assert.equal(model.details.a?.error, null)
})

test('a list read retries a watched detail whose first read failed', async () => {
  const values = new Map([['a', chatInspection('a')]])
  serveMany(values, [])
  const model = createArtifactActions('store')
  await model.start()
  const served = globalThis.fetch
  globalThis.fetch = async (input, init) =>
    urlOf(input).includes('/api/artifact-actions/')
      ? new Response('{"message":"down"}', { status: 500 })
      : served(input, init)
  model.watchDetail('a')
  await model.loadDetail('a')
  assert.ok(model.details.a?.error)
  assert.ok(!model.details.a?.inspection)
  globalThis.fetch = served
  await model.list()
  await model.loadDetail('a')
  assert.ok(model.details.a?.inspection)
  assert.equal(model.details.a?.error, null)
})
