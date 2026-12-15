import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRenderer, defineComponent } from 'vue'
import { createI18n } from 'vue-i18n'
import { createPinia } from 'pinia'
import type { QNotifyCreateOptions } from 'quasar'
import en from '@/i18n/en-US/index'
import { useAgentStore } from '@/stores/agent-store'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { useWikiOperationNotices } from '@/composables/wiki/use-wiki-operation-notices'
import { wikiOperationsApi } from '@/api/wiki-operations'
import { operation } from '../../fixtures/wiki-operation.ts'

// A renderer supplies the composable lifecycle without a browser DOM.
const renderer = createRenderer<object, object>({
  patchProp() {},
  insert() {},
  remove() {},
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  setText() {},
  setElementText() {},
  parentNode: () => null,
  nextSibling: () => null
})

function mount() {
  const pinia = createPinia()
  const store = useWikiOperationsStore(pinia)
  const notices: QNotifyCreateOptions[] = []
  const app = renderer.createApp(
    defineComponent({
      setup() {
        useWikiOperationNotices(options => notices.push(options))
        return () => null
      }
    })
  )
  app.use(pinia)
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }))
  app.mount({})
  return { app, store, notices, agent: useAgentStore(pinia) }
}

test('catch-up load reports a missed completion once and opens the report', async t => {
  const { app, store, notices } = mount()
  t.after(() => app.unmount())
  let result = [operation('old', { state: 'completed' }), operation('active')]
  t.mock.method(wikiOperationsApi, 'list', async () => ({ operations: result }))
  await store.load()
  assert.equal(notices.length, 0)
  result = result.map(item => ({ ...item, state: 'completed' }))
  await store.load()
  await store.load()
  assert.equal(notices.length, 1)
  assert.equal(notices[0]?.color, 'positive')
  const open = t.mock.method(store, 'openOperation', async () => {})
  notices[0]?.actions?.[0]?.handler?.()
  assert.deepEqual(open.mock.calls[0]?.arguments, ['active'])
})

test('partial results warn, own cancellation stays silent, query and save_answer report their end', t => {
  const { app, store, notices } = mount()
  t.after(() => app.unmount())
  store.operations = [
    operation('partial'),
    operation('own'),
    operation('other'),
    operation('query', { kind: 'query' }),
    operation('save', { kind: 'save_answer' })
  ]
  store.loaded = true
  store.ownCancellations.add('own')
  store.operations = store.operations.map(item => ({
    ...item,
    state: item.id === 'own' || item.id === 'other' ? 'cancelled' : 'completed',
    targets:
      item.id === 'partial'
        ? [
            {
              wikiId: 'w',
              wikiName: 'Wiki',
              state: 'recovery_required',
              phase: 'recovery',
              sourceFile: null,
              receipt: null,
              error: 'Conflict',
              updatedAt: ''
            }
          ]
        : []
  }))
  assert.deepEqual(
    notices.map(item => item.color),
    ['warning', 'info', 'positive', 'positive']
  )
})

test('a lint announces its own end with lint text, and a failure shows its cause', t => {
  const { app, store, notices } = mount()
  t.after(() => app.unmount())
  store.operations = [
    operation('done', { kind: 'lint' }),
    operation('broken', { kind: 'lint' })
  ]
  store.loaded = true
  store.operations = [
    operation('done', { kind: 'lint', state: 'completed' }),
    operation('broken', { kind: 'lint', state: 'failed', error: 'Timed out' })
  ]
  assert.deepEqual(
    notices.map(item => item.message),
    ['The lint finished', 'The lint failed']
  )
  assert.equal(notices[0]?.color, 'positive')
  assert.equal(notices[1]?.caption, 'Timed out')
  assert.equal(notices[1]?.color, 'negative')
})

test('a step that waits for the user opens the dialog of an own operation', t => {
  const { app, store, notices } = mount()
  t.after(() => app.unmount())
  const open = t.mock.method(store, 'openOperation', async () => {})
  store.operations = [
    operation('own', { phase: 'routing' }),
    operation('chat', { phase: 'routing' }),
    operation('ask', { kind: 'query', phase: 'querying' })
  ]
  store.loaded = true
  store.ownStarts.add('own')
  store.ownStarts.add('ask')
  store.operations = store.operations.map(item =>
    item.kind === 'query'
      ? {
          ...item,
          state: 'completed',
          answer: { text: 'A', hash: 'h', citations: [], expiresAt: '' }
        }
      : { ...item, state: 'awaiting_targets' }
  )
  // The first own step opens the dialog. The dialog of the stub stays closed.
  assert.deepEqual(
    open.mock.calls.map(call => call.arguments[0]),
    ['own', 'ask']
  )
  // An operation from a chat waits behind a toast with the view action.
  assert.deepEqual(
    notices.map(item => item.message),
    ['The librarian proposed wikis. Confirm the targets.']
  )
  notices[0]?.actions?.[0]?.handler?.()
  assert.equal(open.mock.calls.at(-1)?.arguments[0], 'chat')
})

test('a waiting step of an own operation is a toast while another dialog is open', t => {
  const { app, store, notices } = mount()
  t.after(() => app.unmount())
  const open = t.mock.method(store, 'openOperation', async () => {})
  store.operations = [operation('own', { phase: 'routing' })]
  store.loaded = true
  store.ownStarts.add('own')
  store.dialog = true
  store.operations = [
    operation('own', { phase: 'routing', state: 'awaiting_targets' })
  ]
  assert.equal(open.mock.callCount(), 0)
  assert.equal(notices.length, 1)
})

test('an operation of a shown chat gets a card, a hidden chat gets a go-to toast, a closed chat the old toast', t => {
  const { app, store, notices, agent } = mount()
  t.after(() => app.unmount())
  agent.enabled = true
  agent.chatsLoaded = true
  agent.chats = {
    c1: { info: { id: 'c1', name: 'Chat one' }, chat: {} },
    c2: { info: { id: 'c2', name: 'Chat two' }, chat: {} }
  } as never
  agent.panelOpen = true
  agent.activeId = 'c2'
  const openChat = t.mock.method(agent, 'openChat', () => {})
  store.operations = [
    operation('hidden', { requesterSessionId: 'c1' }),
    operation('shown', { requesterSessionId: 'c2' }),
    operation('closed', { requesterSessionId: 'gone' }),
    operation('ui')
  ]
  store.loaded = true
  store.operations = store.operations.map(item => ({
    ...item,
    state: 'awaiting_choice'
  }))
  assert.deepEqual(
    notices.map(item => item.message),
    [
      'Chat "Chat one" waits for your answer',
      'Choose a librarian to continue',
      'Choose a librarian to continue'
    ]
  )
  notices[0]?.actions?.[0]?.handler?.()
  assert.deepEqual(openChat.mock.calls[0]?.arguments, ['c1'])
  // The result of a chat operation comes into the chat; no toast repeats it.
  store.operations = store.operations.map(item => ({
    ...item,
    state: 'cancelled'
  }))
  assert.equal(notices.length, 5)
})

test('before the chat list loads a chat operation shows no toast', t => {
  const { app, store, notices, agent } = mount()
  t.after(() => app.unmount())
  agent.enabled = true
  agent.chatsLoaded = false
  store.operations = [operation('o1', { requesterSessionId: 'c1' })]
  store.loaded = true
  store.operations = [
    operation('o1', { requesterSessionId: 'c1', state: 'awaiting_choice' })
  ]
  assert.equal(notices.length, 0)
  // The list loads and the chat is gone: the operation shows as before.
  agent.chatsLoaded = true
  assert.deepEqual(
    notices.map(item => item.message),
    ['Choose a librarian to continue']
  )
})
