import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRenderer, defineComponent, type Ref } from 'vue'
import { createI18n } from 'vue-i18n'
import { createPinia } from 'pinia'
import en from '@/i18n/en-US/index'
import { useAgentStore } from '@/stores/agent-store'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { useValidatorChoiceStore } from '@/stores/validator-choice-store'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import {
  useArtifactActionsStore,
  createArtifactActions
} from '@/stores/artifact-actions-store'
import { artifactActionsApi } from '@/api/artifact-actions'
import { useWikiStore } from '@/stores/wiki-store'
import {
  useChatSystemRequests,
  useChatsWithSystemRequests,
  type ChatSystemRequest
} from '@/composables/use-chat-system-requests'
import { wikiOperationsApi } from '@/api/wiki-operations'
import { wikiApi } from '@/api/wiki'
import { agentTemplatesApi } from '@/api/agent-templates'
import { ApiRequestError } from '@/api/client'
import {
  SystemRequestExpiredError,
  SystemRequestNotConfirmedError,
  SystemRequestPartialScopeError,
  SystemRequestResolvedError,
  SystemRequestStaleError
} from '@/utils/system-requests/surface'
import type { AgentChatEntry } from '@/utils/agent-chat'
import type {
  ArtifactActionInspection,
  PendingValidatorChoice,
  Wiki
} from '@/api/types'
import { operation } from '../fixtures/wiki-operation.ts'

const PRESET = {
  id: 'pi',
  title: 'pi',
  available: true,
  autoApprovesEdits: false
}
const FIRST_WIKI = { id: 'w1', name: 'First' } as Wiki
const SECOND_WIKI = { id: 'w2', name: 'Second' } as Wiki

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

function settle() {
  return new Promise(resolve => setImmediate(resolve))
}

function chatEntry(id: string) {
  return {
    info: { id, name: `Chat ${id}`, presetId: 'pi' },
    chat: { items: [], permissions: [], status: 'ready', uiEpoch: 0 }
  } as unknown as AgentChatEntry
}

function choice(
  id: string,
  sessionId: string,
  over: Partial<PendingValidatorChoice> = {}
): PendingValidatorChoice {
  return {
    id,
    validationId: 'v',
    changeSetId: 'cs',
    version: 1,
    sessionId,
    presetId: 'pi',
    reason: null,
    expiresAt: Date.now() + 60000,
    ...over
  }
}

function mount(t: { after: (fn: () => void) => void; mock: any }) {
  const pinia = createPinia()
  const agent = useAgentStore(pinia)
  const wiki = useWikiOperationsStore(pinia)
  const validators = useValidatorChoiceStore(pinia)
  agent.enabled = true
  agent.chatsLoaded = true
  agent.presets = [PRESET]
  agent.chats = { c1: chatEntry('c1'), c2: chatEntry('c2') }
  useWikiStore(pinia).wikis = [FIRST_WIKI, SECOND_WIKI]
  useAgentTemplateStore(pinia).templates = []
  t.mock.method(wikiApi, 'list', async () => ({
    wikis: [FIRST_WIKI, SECOND_WIKI],
    root: ''
  }))
  t.mock.method(agentTemplatesApi, 'list', async () => [])
  let requests!: Ref<ChatSystemRequest[]>
  let waiting!: Ref<Set<string>>
  const app = renderer.createApp(
    defineComponent({
      setup() {
        requests = useChatSystemRequests('c1') as Ref<ChatSystemRequest[]>
        waiting = useChatsWithSystemRequests() as Ref<Set<string>>
        return () => null
      }
    })
  )
  app.use(pinia)
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }))
  const original = globalThis.fetch
  const calls: { url: string; method: string; body?: unknown }[] = []
  globalThis.fetch = async (input: unknown, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    })
    return new Response(JSON.stringify(validators.requests), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    })
  }
  app.mount({})
  t.after(() => {
    app.unmount()
    globalThis.fetch = original
  })
  return {
    agent,
    wiki,
    actions: useArtifactActionsStore(pinia),
    validators,
    calls,
    requests: () => requests.value,
    waiting: () => waiting.value
  }
}

test('only requests of this chat appear, and only once the chat list is loaded', t => {
  const view = mount(t)
  view.validators.requests = [choice('a', 'c1'), choice('b', 'c2')]
  view.wiki.operations = [
    operation('o1', {
      state: 'awaiting_choice',
      requesterSessionId: 'c1'
    }),
    operation('o2', { state: 'awaiting_choice', requesterSessionId: 'c2' }),
    operation('o3', { state: 'awaiting_choice' })
  ]
  assert.deepEqual(
    view.requests().map(item => item.id),
    ['validator:a', 'wiki:o1:choice']
  )
  assert.deepEqual([...view.waiting()].sort(), ['c1', 'c2'])
  view.agent.chatsLoaded = false
  assert.deepEqual(view.requests(), [])
})

test('a request leaves when its chat closes or the server drops it', t => {
  const view = mount(t)
  view.validators.requests = [choice('a', 'c1')]
  view.wiki.operations = [
    operation('o1', { state: 'awaiting_targets', requesterSessionId: 'c1' })
  ]
  assert.equal(view.requests().length, 2)
  view.validators.requests = []
  view.wiki.operations = [
    operation('o1', { state: 'running', requesterSessionId: 'c1' })
  ]
  assert.equal(view.requests().length, 0)
  view.validators.requests = [choice('a', 'c1')]
  view.agent.chats = { c2: chatEntry('c2') }
  assert.equal(view.requests().length, 0)
})

test('a list read without changes keeps the key, and options change it', t => {
  const view = mount(t)
  view.validators.requests = [choice('a', 'c1')]
  const first = view.requests()[0]!
  view.validators.requests = [choice('a', 'c1')]
  assert.equal(view.requests()[0]!.key, first.key)
  view.agent.presets = [PRESET, { ...PRESET, id: 'other', title: 'Other' }]
  assert.notEqual(view.requests()[0]!.key, first.key)
})

test('the validator card decides through the same call as the dialog', async t => {
  const view = mount(t)
  view.validators.requests = [choice('a', 'c1')]
  const request = view.requests()[0]!
  await request.perform('start', { choice: ['preset:pi'] })
  const post = view.calls.find(call => call.method === 'POST')
  assert.equal(post?.url, '/api/artifact-validator-choices/a')
  assert.deepEqual(post?.body, { choice: { presetId: 'pi' } })
  await request.perform('reject', {})
  assert.deepEqual(view.calls.filter(call => call.method === 'POST')[1]?.body, {
    choice: null
  })
  await assert.rejects(
    request.perform('start', { choice: ['preset:gone'] }),
    SystemRequestStaleError
  )
})

test('a refused template start reads the templates again', async t => {
  const view = mount(t)
  const template = {
    id: 't1',
    name: 'Fast',
    presetId: 'pi',
    modelId: 'm',
    level: null,
    roles: [],
    revision: 1
  }
  let loads = 0
  t.mock.method(agentTemplatesApi, 'list', async () => {
    loads++
    return [template]
  })
  const templates = useAgentTemplateStore()
  templates.templates = [template] as never
  view.validators.requests = [choice('a', 'c1')]
  t.mock.method(view.validators, 'decide', async () => {
    throw new ApiRequestError('stale revision', 409)
  })
  // Let the read that the shown card started finish first.
  await templates.load()
  await view.validators.load()
  view.validators.requests = [choice('a', 'c1')]
  await settle()
  await templates.load()
  const before = loads
  await assert.rejects(
    view.requests()[0]!.perform('start', { choice: ['template:t1'] })
  )
  await settle()
  assert.equal(loads, before + 1)
  await assert.rejects(view.requests()[0]!.perform('reject', {}))
  await settle()
  assert.equal(loads, before + 1)
})

test('a wiki answer by id leaves the open dialog of another operation alone', async t => {
  const view = mount(t)
  view.wiki.operations = [
    operation('shown', { state: 'running' }),
    operation('o1', { state: 'awaiting_choice', requesterSessionId: 'c1' })
  ]
  view.wiki.selectedId = 'shown'
  view.wiki.dialog = true
  const chosen: unknown[] = []
  t.mock.method(
    wikiOperationsApi,
    'choose',
    async (id: string, pick: unknown) => {
      chosen.push([id, pick])
      return operation(id, { state: 'queued', requesterSessionId: 'c1' })
    }
  )
  await view.requests()[0]!.perform('start', { choice: ['preset:pi'] })
  assert.deepEqual(chosen, [['o1', { presetId: 'pi' }]])
  assert.equal(view.wiki.selectedId, 'shown')
  assert.equal(view.wiki.dialog, true)
  assert.equal(view.wiki.ownStarts.has('o1'), false)
  assert.equal(
    view.wiki.operations.find(item => item.id === 'o1')?.state,
    'queued'
  )
  assert.equal(view.requests().length, 0)
})

test('the targets card confirms only proposed wikis and can reject', async t => {
  const view = mount(t)
  view.wiki.operations = [
    operation('o1', {
      state: 'awaiting_targets',
      requesterSessionId: 'c1',
      routeProposal: {
        wikiIds: ['w1', 'missing'],
        newWiki: { name: 'New', description: '', language: 'en' },
        reason: 'because'
      }
    })
  ]
  const request = view.requests()[0]!
  const confirmed: unknown[] = []
  t.mock.method(
    wikiOperationsApi,
    'targets',
    async (id: string, input: unknown) => {
      confirmed.push([id, input])
      return operation(id, { state: 'queued', requesterSessionId: 'c1' })
    }
  )
  await assert.rejects(
    request.perform('confirm', { targets: ['w2'] }),
    SystemRequestStaleError
  )
  await request.perform('confirm', { targets: ['w1'] })
  assert.deepEqual(confirmed, [['o1', { wikiIds: ['w1'] }]])
  const cancelled: string[] = []
  t.mock.method(wikiOperationsApi, 'cancel', async (id: string) => {
    cancelled.push(id)
    return operation(id, { state: 'cancelled' })
  })
  await request.perform('cancel', {})
  assert.deepEqual(cancelled, ['o1'])
  assert.equal(view.wiki.ownCancellations.has('o1'), true)
})

test('the new wiki button opens the existing dialog', async t => {
  const view = mount(t)
  view.wiki.operations = [
    operation('o1', {
      state: 'awaiting_targets',
      requesterSessionId: 'c1',
      routeProposal: { wikiIds: [], newWiki: null, reason: '' }
    })
  ]
  const open = t.mock.method(view.wiki, 'openOperation', async () => {})
  await view.requests()[0]!.perform('openNewWiki', {})
  assert.deepEqual(open.mock.calls[0]?.arguments, ['o1'])
})

test('a refusal reloads the list and is thrown; a saved answer leaves', async t => {
  const view = mount(t)
  view.wiki.operations = [
    operation('q1', {
      kind: 'query',
      state: 'completed',
      requesterSessionId: 'c1',
      wikiIds: ['w1'],
      answer: { text: 'a', hash: 'h', citations: [], expiresAt: 'x' }
    })
  ]
  const request = view.requests()[0]!
  assert.equal(request.kind, 'answer')
  let reloads = 0
  t.mock.method(wikiOperationsApi, 'list', async () => {
    reloads++
    return { operations: view.wiki.operations }
  })
  t.mock.method(wikiOperationsApi, 'saveAnswer', async () => {
    throw new ApiRequestError('gone', 410)
  })
  await assert.rejects(request.perform('save', { targets: ['w1'] }), error => {
    assert.equal((error as ApiRequestError).status, 410)
    return true
  })
  assert.equal(reloads, 1)
  t.mock.method(wikiOperationsApi, 'saveAnswer', async () =>
    operation('s1', { kind: 'save_answer', state: 'running' })
  )
  await request.perform('save', { targets: ['w1'] })
  assert.equal(view.requests().length, 0)
  view.wiki.operations = view.wiki.operations.map(item => ({
    ...item,
    answerExpired: true
  }))
  assert.equal(view.requests().length, 0)
})

test('an expired answer shows no card', t => {
  const view = mount(t)
  view.wiki.operations = [
    operation('q1', {
      kind: 'query',
      state: 'completed',
      requesterSessionId: 'c1',
      answerExpired: true,
      answer: { text: 'a', hash: 'h', citations: [], expiresAt: 'x' }
    })
  ]
  assert.equal(view.requests().length, 0)
})

test('an event of the chat with any content creates no system request', t => {
  const view = mount(t)
  const entry = view.agent.chats.c1!
  entry.chat.items = [
    {
      kind: 'ui',
      id: 1,
      surfaceId: 'request',
      revision: 1,
      title: 'Application request',
      messages: [],
      snapshot: {
        catalogId: 'x',
        components: [{ id: 'root', component: 'Text', text: 'Start' }]
      }
    }
  ] as never
  assert.equal(view.requests().length, 0)
  assert.equal(view.waiting().size, 0)
})

test('a retained targets action rejects a wiki removed after rendering', async t => {
  const view = mount(t)
  view.wiki.operations = [
    operation('o1', {
      state: 'awaiting_targets',
      requesterSessionId: 'c1',
      routeProposal: { wikiIds: ['w1'], reason: '', newWiki: null }
    })
  ]
  const request = view.requests()[0]!
  useWikiStore().wikis = [SECOND_WIKI]
  const confirm = t.mock.method(view.wiki, 'confirmTargetsFor', async () => {})
  await assert.rejects(
    request.perform('confirm', { targets: ['w1'] }),
    SystemRequestStaleError
  )
  assert.equal(confirm.mock.callCount(), 0)
})

function lifecycleInspection(
  id: string,
  sessionId: string,
  over: Partial<ArtifactActionInspection> = {}
): ArtifactActionInspection {
  return {
    storeId: 'store',
    pending: {
      id,
      sessionId,
      expiresAt: Date.now() + 60000,
      action: {} as never,
      actionDigest: 'a',
      manifestDigest: 'm'
    },
    phase: 'pending',
    canExecute: false,
    ready: true,
    problem: null,
    proposal: null,
    validation: null,
    preview: null,
    authorizationId: null,
    ...over
  }
}

/** A lifecycle queue with the given requests; the API answers from `values`. */
function withQueue(
  t: Parameters<typeof mount>[0],
  values: Map<string, ArtifactActionInspection>
) {
  const view = mount(t)
  const model = createArtifactActions('store')
  const writes: string[] = []
  t.mock.method(artifactActionsApi, 'inspect', async (id: string) => {
    const found = values.get(id)
    if (!found) throw new ApiRequestError('gone', 404)
    return found
  })
  t.mock.method(artifactActionsApi, 'list', async () => ({
    storeId: 'store',
    items: [...values.values()].map(item => item.pending)
  }))
  t.mock.method(artifactActionsApi, 'approve', async (id: string) => {
    writes.push(`approve:${id}`)
    return { authorizationId: 'g', expiresAt: 0 }
  })
  t.mock.method(artifactActionsApi, 'revoke', async (id: string) => {
    writes.push(`revoke:${id}`)
    return { revoked: true }
  })
  view.actions.model = model
  model.state.items = [...values.values()].map(item => ({
    ...item.pending,
    summary: null
  }))
  return { ...view, model, writes }
}

test('a lifecycle card appears for its chat only after the scope is read', async t => {
  const values = new Map([
    ['a', lifecycleInspection('a', 'c1')],
    ['b', lifecycleInspection('b', 'c2')]
  ])
  const view = withQueue(t, values)
  assert.deepEqual(view.requests(), [])
  await settle()
  assert.deepEqual(
    view.requests().map(item => item.id),
    ['lifecycle:a']
  )
  assert.deepEqual([...view.waiting()].sort(), ['c1', 'c2'])
  view.agent.chatsLoaded = false
  assert.deepEqual(view.requests(), [])
})

test('the lifecycle card opens the dialog without a request and approves with the shown scope', async t => {
  const values = new Map([['a', lifecycleInspection('a', 'c1')]])
  const view = withQueue(t, values)
  await settle()
  const request = view.requests()[0]!
  await request.perform('open', {})
  assert.equal(view.actions.openRequest?.id, 'a')
  assert.deepEqual(view.writes, [])
  await assert.rejects(
    request.perform('approve', { confirmed: [] }),
    SystemRequestNotConfirmedError
  )
  assert.deepEqual(view.writes, [])
  await request.perform('approve', { confirmed: ['confirmed'] })
  assert.deepEqual(view.writes, ['approve:a'])
  values.clear()
  await view.model.list()
  assert.deepEqual(
    view.requests().map(item => item.id),
    ['lifecycle:a:result']
  )
})

test('a changed scope turns the retained action into a stale refusal', async t => {
  const values = new Map([['a', lifecycleInspection('a', 'c1')]])
  const view = withQueue(t, values)
  await settle()
  const request = view.requests()[0]!
  const original = values.get('a')!
  values.set('a', {
    ...original,
    pending: { ...original.pending, actionDigest: 'moved' }
  })
  await assert.rejects(
    request.perform('approve', { confirmed: ['confirmed'] }),
    SystemRequestStaleError
  )
  assert.deepEqual(view.writes, [])
})

test('a request that is gone refuses as resolved', async t => {
  const values = new Map([['a', lifecycleInspection('a', 'c1')]])
  const view = withQueue(t, values)
  await settle()
  const request = view.requests()[0]!
  values.clear()
  await assert.rejects(
    request.perform('reject', {}),
    SystemRequestResolvedError
  )
})

test('the lifecycle card does not offer approve for a scope it cannot show in full', async t => {
  const proposal = {
    changeSet: {
      command: 'submit_review',
      reason: '',
      targetStatuses: [],
      relationChanges: [{}],
      supplementDispositions: []
    }
  } as never
  const values = new Map([['a', lifecycleInspection('a', 'c1', { proposal })]])
  const view = withQueue(t, values)
  await settle()
  const request = view.requests()[0]!
  assert.ok(!JSON.stringify(request.messages).includes('"confirm"'))
  await assert.rejects(
    request.perform('approve', { confirmed: ['confirmed'] }),
    SystemRequestPartialScopeError
  )
  assert.deepEqual(view.writes, [])
})

test('a refused approval of an expired request maps to the expired error', async t => {
  const values = new Map([['a', lifecycleInspection('a', 'c1')]])
  const view = withQueue(t, values)
  await settle()
  const request = view.requests()[0]!
  t.mock.method(artifactActionsApi, 'approve', async () => {
    throw new ApiRequestError('expired', 403)
  })
  await assert.rejects(
    request.perform('approve', { confirmed: ['confirmed'] }),
    SystemRequestExpiredError
  )
})

test('a failed card decision does not reset the queue dialog', async t => {
  const values = new Map([['a', lifecycleInspection('a', 'c1')]])
  const view = withQueue(t, values)
  await settle()
  const request = view.requests()[0]!
  view.model.state.confirmed = true
  t.mock.method(artifactActionsApi, 'approve', async () => {
    throw new ApiRequestError('down', 500)
  })
  await assert.rejects(request.perform('approve', { confirmed: ['confirmed'] }))
  assert.equal(view.model.state.confirmed, true)
})
