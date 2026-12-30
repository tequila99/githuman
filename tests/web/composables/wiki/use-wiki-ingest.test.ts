import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextTick } from 'vue'
import { wikiOperationsApi } from '@/api/wiki-operations'
import { operation, selectOperation } from '../../fixtures/wiki-operation.ts'
import { mountWikiIngest as mount } from '../../fixtures/mount-wiki-ingest.ts'

test('closing an active dialog hides it without cancellation', async t => {
  const { store, form } = mount(t)
  selectOperation(store, operation('active'))
  store.dialog = true
  await nextTick()
  const cancel = t.mock.method(store, 'cancel')
  form.close()
  assert.equal(store.dialog, false)
  assert.equal(store.operation?.id, 'active')
  assert.equal(cancel.mock.callCount(), 0)
})

test('explicit start hides the dialog only after success', async t => {
  const { store, form } = mount(t)
  store.open({ storageId: 's', noteId: 'n', path: 'Note.md' })
  await nextTick()
  form.targets.value = ['w']
  const start = t.mock.method(wikiOperationsApi, 'start', async () => {
    throw new Error('Offline')
  })
  await form.start()
  assert.equal(store.dialog, true)
  start.mock.mockImplementation(async () => operation('active'))
  await form.start()
  assert.equal(store.dialog, false)
})

test('target and template drafts survive hide, reopen and switching operations', async t => {
  const { store, form } = mount(t)
  const proposal = { wikiIds: ['suggested'], newWiki: null, reason: 'Reason' }
  const first = operation('first', {
    state: 'awaiting_targets',
    routeProposal: proposal
  })
  const second = operation('second', { state: 'running' })
  store.operations = [first, second]
  t.mock.method(wikiOperationsApi, 'get', async (id: string) =>
    id === 'first' ? first : second
  )
  t.mock.method(wikiOperationsApi, 'transcript', async () => ({ entries: [] }))
  await store.openOperation('first')
  await nextTick()
  form.targets.value = ['chosen']
  form.templateId.value = 'template'
  store.hide()
  await nextTick()
  await store.openOperation('first')
  await nextTick()
  assert.deepEqual(form.targets.value, ['chosen'])
  assert.equal(form.templateId.value, 'template')
  await store.openOperation('second')
  await nextTick()
  assert.deepEqual(form.targets.value, [])
  await store.openOperation('first')
  await nextTick()
  assert.deepEqual(form.targets.value, ['chosen'])
  assert.equal(form.templateId.value, 'template')
})

test('automatic start stays open for the librarian choice', async t => {
  const { store, form } = mount(t)
  store.open({ storageId: 's', noteId: 'n', path: 'Note.md' })
  await nextTick()
  form.auto.value = true
  t.mock.method(wikiOperationsApi, 'start', async () =>
    operation('auto', { state: 'awaiting_choice' })
  )
  await form.start()
  assert.equal(store.dialog, true)
})
