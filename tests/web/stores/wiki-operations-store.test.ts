import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { wikiOperationsApi } from '@/api/wiki-operations'
import { operation, selectOperation } from '../fixtures/wiki-operation.ts'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'

test('hide preserves the selected operation, including its terminal report', async t => {
  setActivePinia(createPinia())
  const store = useWikiOperationsStore()
  const next = operation('done', { state: 'completed', report: 'Report' })
  store.operations = [
    operation('active'),
    next,
    operation('query', { kind: 'query' }),
    operation('save', { kind: 'save_answer' })
  ]
  t.mock.method(wikiOperationsApi, 'get', async () => next)
  t.mock.method(wikiOperationsApi, 'transcript', async () => ({ entries: [] }))
  const cancel = t.mock.method(wikiOperationsApi, 'cancel')
  await store.openOperation('done')
  store.hide()
  assert.equal(store.operation?.report, 'Report')
  assert.equal(store.dialog, false)
  assert.equal(cancel.mock.callCount(), 0)
  // Every active kind shows in the menu (ADR 0157).
  assert.deepEqual(
    store.activeOperations.map(item => item.id),
    ['active', 'query', 'save']
  )
})

test('start failure returns null and preserves the form', async t => {
  setActivePinia(createPinia())
  const store = useWikiOperationsStore()
  store.open({ storageId: 's', noteId: 'n', path: 'Note.md' })
  t.mock.method(wikiOperationsApi, 'start', async () => {
    throw new Error('Offline')
  })
  assert.equal(await store.start({ requestId: 'r', wikiIds: ['w'] }), null)
  assert.equal(store.error, 'Offline')
  assert.equal(store.dialog, true)
  assert.equal(store.selectedId, null)
})

test('failed cancellation keeps the operation visible and reports the error', async t => {
  setActivePinia(createPinia())
  const store = useWikiOperationsStore()
  store.operations = [operation('active')]
  t.mock.method(wikiOperationsApi, 'cancel', async () => {
    throw new Error('Conflict')
  })
  assert.equal(await store.cancel('active'), false)
  assert.equal(store.activeOperations.length, 1)
  assert.equal(store.ownCancellations.has('active'), false)
  assert.equal(store.error, 'Conflict')
})

test('a delayed choice response does not change the newly selected operation', async t => {
  setActivePinia(createPinia())
  const store = useWikiOperationsStore()
  selectOperation(store, operation('first', { state: 'awaiting_choice' }))
  let resolve!: (value: ReturnType<typeof operation>) => void
  t.mock.method(
    wikiOperationsApi,
    'choose',
    () =>
      new Promise(done => {
        resolve = done
      })
  )
  const pending = store.choose({ presetId: 'test' })
  selectOperation(store, operation('second'))
  resolve(operation('first', { state: 'queued' }))
  await pending
  assert.equal(store.selectedId, 'second')
  assert.equal(
    store.operations.find(item => item.id === 'first')?.state,
    'queued'
  )
})

test('a delayed running response cannot resurrect a completed operation', async t => {
  setActivePinia(createPinia())
  const store = useWikiOperationsStore()
  selectOperation(store, operation('first'))
  let resolve!: (value: ReturnType<typeof operation>) => void
  t.mock.method(
    wikiOperationsApi,
    'get',
    () =>
      new Promise(done => {
        resolve = done
      })
  )
  t.mock.method(wikiOperationsApi, 'transcript', async () => ({ entries: [] }))
  const pending = store.loadOperation('first')
  t.mock.method(wikiOperationsApi, 'list', async () => ({
    operations: [operation('first', { state: 'completed' })]
  }))
  await store.load()
  resolve(operation('first'))
  await pending
  assert.equal(store.operation?.state, 'completed')
  assert.equal(store.activeOperations.length, 0)
})

test('a delayed queued choice response cannot hide a newer decision badge', async t => {
  setActivePinia(createPinia())
  const store = useWikiOperationsStore()
  selectOperation(store, operation('first', { state: 'awaiting_choice' }))
  let resolve!: (value: ReturnType<typeof operation>) => void
  t.mock.method(
    wikiOperationsApi,
    'choose',
    () =>
      new Promise(done => {
        resolve = done
      })
  )
  const pending = store.choose({ presetId: 'test' })
  t.mock.method(wikiOperationsApi, 'list', async () => ({
    operations: [operation('first', { state: 'awaiting_targets' })]
  }))
  await store.load()
  resolve(operation('first', { state: 'queued' }))
  await pending
  assert.equal(store.operation?.state, 'awaiting_targets')
})
test('a lint shows in the menu list, and a missing choice opens its dialog', async t => {
  setActivePinia(createPinia())
  const store = useWikiOperationsStore()
  const waiting = operation('lint-1', {
    kind: 'lint',
    state: 'awaiting_choice',
    note: null,
    wikiIds: ['w1']
  })
  const start = t.mock.method(
    wikiOperationsApi,
    'startLint',
    async () => waiting
  )
  t.mock.method(wikiOperationsApi, 'get', async () => waiting)
  t.mock.method(wikiOperationsApi, 'transcript', async () => ({ entries: [] }))
  const started = await store.startLint('w1')
  assert.equal(started.id, 'lint-1')
  assert.equal(start.mock.calls[0]?.arguments[0]?.wikiId, 'w1')
  assert.deepEqual(
    store.activeOperations.map(item => item.id),
    ['lint-1']
  )
  assert.equal(store.dialog, true)
  assert.equal(store.selectedId, 'lint-1')
})

test('a lint that starts at once stays in the background and a failure is thrown', async t => {
  setActivePinia(createPinia())
  const store = useWikiOperationsStore()
  t.mock.method(wikiOperationsApi, 'startLint', async () =>
    operation('lint-2', { kind: 'lint', state: 'running', note: null })
  )
  await store.startLint('w1')
  assert.equal(store.dialog, false)
  assert.equal(store.activeOperations.length, 1)
  t.mock.method(wikiOperationsApi, 'startLint', async () => {
    throw new Error('Conflict')
  })
  await assert.rejects(store.startLint('w1'), /Conflict/)
})

test('a batch of wiki:operation events reads the list once and the shown operation once (ADR 0158)', async t => {
  setActivePinia(createPinia())
  const store = useWikiOperationsStore()
  const shown = operation('shown')
  const list = t.mock.method(wikiOperationsApi, 'list', async () => ({
    operations: [shown, operation('other')]
  }))
  const get = t.mock.method(wikiOperationsApi, 'get', async () => shown)
  t.mock.method(wikiOperationsApi, 'transcript', async () => ({ entries: [] }))
  await store.openOperation('shown')
  get.mock.resetCalls()
  await store.changed(['other', 'a', 'b'])
  assert.equal(list.mock.callCount(), 1)
  assert.equal(get.mock.callCount(), 0)
  await store.changed(['other', 'shown'])
  assert.equal(list.mock.callCount(), 2)
  assert.equal(get.mock.callCount(), 1)
})
