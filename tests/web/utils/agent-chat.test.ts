import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyEnvelope,
  applySessionState,
  canClearChat,
  createChatState,
  hasReviewContext,
  parseEnvelope
} from '@/utils/agent-chat'
import type { AgentChatEvent } from '@/api/types'
import type { AgentChatEntry } from '@/utils/agent-chat'

test('parseEnvelope accepts a well-formed payload and rejects everything else', () => {
  const ok = {
    id: 1,
    at: 1000,
    event: { type: 'stop', stopReason: 'end_turn' }
  }
  assert.deepEqual(parseEnvelope(JSON.stringify(ok)), ok)
  for (const bad of [
    'nope',
    '1',
    'null',
    '{}',
    '{"id":"1","at":1,"event":{"type":"x"}}',
    '{"id":1,"at":1,"event":{}}',
    '{"id":1,"event":{"type":"x"}}',
    '{"id":1,"at":"1","event":{"type":"x"}}',
    '{"id":1,"at":null,"event":{"type":"x"}}'
  ]) {
    assert.equal(parseEnvelope(bad), null, bad)
  }
})

// Each event gets its own fixed time, so the tests can tell which event created an item.
function feed(events: AgentChatEvent[], startId = 1) {
  const state = createChatState()
  events.forEach((event, i) =>
    applyEnvelope(state, {
      id: startId + i,
      at: (startId + i) * 1000,
      event
    })
  )
  return state
}

test('message chunks of the same role are concatenated into one item', () => {
  const state = feed([
    { type: 'message', role: 'agent', text: 'Hel' },
    { type: 'message', role: 'agent', text: 'lo' }
  ])
  assert.equal(state.items.length, 1)
  assert.deepEqual(state.items[0], {
    kind: 'agent',
    id: 'ev:1',
    at: 1000,
    text: 'Hello'
  })
})

test('thoughts, tools and the next user turn split agent text into separate items', () => {
  const state = feed([
    { type: 'message', role: 'thought', text: 'hm' },
    { type: 'message', role: 'agent', text: 'a' },
    { type: 'tool', toolCallId: 't', title: 'Write', status: 'pending' },
    { type: 'message', role: 'agent', text: 'b' }
  ])
  assert.deepEqual(
    state.items.map(i => i.kind),
    ['thought', 'agent', 'tool', 'agent']
  )
})

test('tool updates merge by toolCallId and keep fields that were not resent', () => {
  const state = feed([
    {
      type: 'tool',
      toolCallId: 't1',
      title: 'Write a.txt',
      kind: 'edit',
      status: 'pending',
      locations: ['/r/a.txt']
    },
    {
      type: 'tool',
      toolCallId: 't1',
      diffs: [{ path: '/r/a.txt', oldText: null, newText: 'hi' }]
    },
    { type: 'tool', toolCallId: 't1', status: 'completed' }
  ])
  assert.equal(state.items.length, 1)
  assert.deepEqual(state.items[0], {
    kind: 'tool',
    id: 'tool:t1',
    at: 1000,
    title: 'Write a.txt',
    toolKind: 'edit',
    status: 'completed',
    locations: ['/r/a.txt'],
    diffs: [{ path: '/r/a.txt', oldText: null, newText: 'hi' }],
    output: undefined
  })
})

test('an item keeps the time it came in while chunks and updates arrive', () => {
  const state = feed([
    { type: 'user', text: 'Go', context: [] },
    { type: 'message', role: 'agent', text: 'Hel' },
    { type: 'tool', toolCallId: 't1', title: 'Read', status: 'pending' },
    { type: 'tool', toolCallId: 't1', status: 'completed' },
    { type: 'message', role: 'agent', text: 'Do' },
    { type: 'message', role: 'agent', text: 'ne' },
    { type: 'message', role: 'thought', text: 'hm' },
    { type: 'auto-approved', title: 'Write' }
  ])
  assert.deepEqual(
    state.items.map(item => [item.kind, 'at' in item ? item.at : null]),
    [
      ['user', 1000],
      ['agent', 2000],
      ['tool', 3000],
      ['agent', 5000],
      ['thought', 7000],
      ['auto-approved', 8000]
    ]
  )
})

test('a new item uses the server event time and falls back to client time', () => {
  const state = createChatState()
  applyEnvelope(
    state,
    {
      id: 1,
      at: 1234,
      event: { type: 'user', text: 'Go', context: [] }
    },
    9999
  )
  applyEnvelope(
    state,
    {
      id: 2,
      at: Number.NaN,
      event: { type: 'message', role: 'agent', text: 'Hi' }
    },
    5678
  )
  assert.deepEqual(
    state.items.map(item => ('at' in item ? item.at : null)),
    [1234, 5678]
  )
})

test('items after clear get the time of the new events', () => {
  const state = feed([{ type: 'message', role: 'agent', text: 'Old' }])
  applyEnvelope(state, { id: 2, at: 2000, event: { type: 'clear' } })
  applyEnvelope(state, {
    id: 3,
    at: 3000,
    event: { type: 'message', role: 'agent', text: 'New' }
  })
  assert.deepEqual(state.items, [
    { kind: 'agent', id: 'ev:3', at: 3000, text: 'New' }
  ])
})

test('permission requests are pending until resolved', () => {
  const state = feed([
    {
      type: 'permission',
      requestId: 'r1',
      toolCallId: 't1',
      title: 'Write',
      options: [{ optionId: 'allow', name: 'Yes', kind: 'allow_once' }],
      diffs: []
    }
  ])
  assert.equal(state.permissions.length, 1)
  applyEnvelope(state, {
    id: 2,
    at: 2000,
    event: { type: 'permission-resolved', requestId: 'r1' }
  })
  assert.equal(state.permissions.length, 0)
})

test('status, usage, stop and error events update state', () => {
  const state = feed([
    { type: 'status', status: 'busy' },
    { type: 'usage', used: 10, size: 100, cost: 0.5 },
    { type: 'turn-usage', usage: { context: { used: 10, size: 100 } } },
    { type: 'stop', stopReason: 'end_turn' },
    { type: 'error', message: 'boom' },
    { type: 'status', status: 'ready' }
  ])
  assert.equal(state.status, 'ready')
  assert.deepEqual(state.usage, { used: 10, size: 100, cost: 0.5 })
  assert.deepEqual(state.turnUsage, { context: { used: 10, size: 100 } })
  assert.equal(state.lastStopReason, 'end_turn')
  assert.deepEqual(state.items, [
    { kind: 'error', id: 'ev:5', at: 5000, text: 'boom' }
  ])
})

test('replayed or out-of-order events (id <= lastEventId) are ignored', () => {
  const state = feed([{ type: 'message', role: 'agent', text: 'a' }], 5)
  applyEnvelope(state, {
    id: 5,
    at: 5000,
    event: { type: 'message', role: 'agent', text: 'DUP' }
  })
  applyEnvelope(state, {
    id: 3,
    at: 3000,
    event: { type: 'message', role: 'agent', text: 'OLD' }
  })
  assert.equal(state.items.length, 1)
  assert.equal(state.items[0]?.kind === 'agent' && state.items[0].text, 'a')
  assert.equal(state.lastEventId, 5)
})

test('hasReviewContext sees only user items that carried a review', () => {
  assert.equal(
    hasReviewContext(
      feed([
        { type: 'user', text: 'x', context: [{ kind: 'file', path: 'a' }] }
      ]).items
    ),
    false
  )
  assert.equal(
    hasReviewContext(
      feed([
        {
          type: 'user',
          text: 'x',
          context: [{ kind: 'review', reviewId: 'r' }]
        }
      ]).items
    ),
    true
  )
})

test('a config event replaces the whole option set', () => {
  const state = feed([
    {
      type: 'config',
      options: [
        {
          id: 'model',
          name: 'Model',
          type: 'select',
          currentValue: 'a',
          options: [{ value: 'a', name: 'A' }]
        }
      ]
    },
    {
      type: 'config',
      options: [
        { id: 'fast', name: 'Fast', type: 'boolean', currentValue: true }
      ]
    }
  ])
  assert.deepEqual(
    state.config.map(o => o.id),
    ['fast']
  )
})

test('a commands event replaces the list, a clear empties it and a state without the field gives none', () => {
  const state = feed([
    { type: 'commands', commands: [{ name: 'a', description: 'A' }] },
    { type: 'commands', commands: [{ name: 'b', description: 'B' }] }
  ])
  assert.deepEqual(
    state.commands.map(c => c.name),
    ['b']
  )
  applyEnvelope(state, { id: 9, at: 9, event: { type: 'clear' } })
  assert.deepEqual(state.commands, [])
  applySessionState(state, {
    uiSurfaces: [],
    sessionId: 's',
    status: 'ready',
    autoApprove: false,
    config: [],
    permissions: []
  })
  assert.deepEqual(state.commands, [])
  applySessionState(state, {
    uiSurfaces: [],
    sessionId: 's',
    status: 'ready',
    autoApprove: false,
    config: [],
    commands: [{ name: 'c', description: '' }],
    permissions: []
  })
  assert.deepEqual(state.commands, [{ name: 'c', description: '' }])
})

test('note context deduplicates by storage and UUID after rename', async () => {
  const { mergeContext } = await import('@/utils/agent-chat')
  const note = {
    kind: 'note' as const,
    noteId: 'id',
    storageId: 'storage',
    name: 'old.md'
  }
  assert.equal(mergeContext([note], [{ ...note, name: 'new.md' }]).length, 1)
  assert.equal(
    mergeContext([note], [{ ...note, storageId: 'other' }]).length,
    2
  )
})

test('bus events keep the queue count and untrusted message separate from user prompts', () => {
  const chat = createChatState()
  const message = {
    id: 'm',
    seq: 1,
    senderSessionId: 'a',
    recipientSessionId: 'b',
    type: 'result' as const,
    chainId: 'chain',
    causationId: null,
    hop: 0,
    body: '<script>untrusted</script>',
    bodyBytes: 26,
    status: 'queued' as const,
    requestId: 'r',
    askExpiresAt: null,
    askId: null,
    createdAt: '2026-12-01T00:00:00Z',
    deliveredAt: null,
    truncated: false,
    uri: 'githuman://bus/message/m'
  }
  applyEnvelope(chat, {
    id: 1,
    at: 100,
    event: { type: 'bus-message', message }
  })
  applyEnvelope(chat, {
    id: 2,
    at: 200,
    event: { type: 'bus-inbox', pending: 1 }
  })
  applyEnvelope(chat, {
    id: 1,
    at: 100,
    event: { type: 'bus-message', message }
  })
  assert.equal(chat.items.length, 1)
  assert.deepEqual(chat.items[0], { kind: 'bus', id: 'ev:1', at: 100, message })
  assert.equal(chat.busPending, 1)
  applyEnvelope(chat, {
    id: 3,
    at: 300,
    event: { type: 'bus-inbox', pending: 0 }
  })
  assert.equal(chat.busPending, 0)
  const question = {
    ...message,
    type: 'ask' as const,
    askState: 'waiting' as const
  }
  applyEnvelope(chat, {
    id: 4,
    at: 400,
    event: { type: 'bus-message', message: question }
  })
  applyEnvelope(chat, {
    id: 5,
    at: 500,
    event: { type: 'bus-inbox', pending: 0, waiting: 1 }
  })
  assert.equal(chat.items.length, 1)
  assert.equal(chat.busWaiting, 1)
  const answered = { ...question, askState: 'answered' as const }
  applyEnvelope(chat, {
    id: 6,
    at: 600,
    event: { type: 'bus-message', message: answered }
  })
  applyEnvelope(chat, {
    id: 7,
    at: 700,
    event: { type: 'bus-inbox', pending: 0, waiting: 0 }
  })
  assert.equal(chat.items.length, 1)
  assert.deepEqual(chat.items[0], {
    kind: 'bus',
    id: 'ev:1',
    at: 100,
    message: answered
  })
  assert.equal(chat.busWaiting, 0)
})

test('a clear event empties the transcript, requests, settings and usage only', () => {
  const state = createChatState()
  const events: AgentChatEvent[] = [
    { type: 'status', status: 'ready' },
    { type: 'auto-approve', enabled: true },
    { type: 'bus-inbox', pending: 1, waiting: 1 },
    { type: 'message', role: 'agent', text: 'hi' },
    {
      type: 'permission',
      requestId: 'r',
      toolCallId: 't',
      title: 'Edit',
      options: [],
      diffs: []
    },
    { type: 'usage', used: 1, size: 2 },
    { type: 'turn-usage', usage: { context: { used: 1, size: 2 } } },
    { type: 'stop', stopReason: 'end_turn' },
    {
      type: 'config',
      options: [
        { id: 'fast', name: 'Fast', type: 'boolean', currentValue: true }
      ]
    },
    { type: 'clear' }
  ]
  events.forEach((event, index) =>
    applyEnvelope(state, { id: index + 1, at: index + 1, event })
  )
  assert.deepEqual(state.items, [])
  assert.deepEqual(state.permissions, [])
  assert.deepEqual(state.config, [])
  assert.equal(state.usage, null)
  assert.equal(state.turnUsage, null)
  assert.equal(state.lastStopReason, null)
  assert.equal(state.status, 'starting')
  assert.equal(state.autoApprove, true)
  assert.equal(state.busPending, 1)
  assert.equal(state.busWaiting, 1)
})

function chatEntry(
  info: Partial<AgentChatEntry['info']> = {},
  chat: Partial<AgentChatEntry['chat']> = {},
  closing = false
): AgentChatEntry {
  return {
    info: {
      id: 's',
      presetId: 'p',
      name: 'Chat',
      status: 'ready',
      reviewId: null,
      autoApprove: false,
      error: null,
      ...info
    },
    chat: { ...createChatState(), status: 'ready', ...chat },
    pendingContext: [],
    error: null,
    reviewStale: false,
    closing,
    seq: 1
  }
}

test('only a ready normal chat without open requests or locks can be cleared', () => {
  assert.equal(canClearChat(chatEntry()), true)
  assert.equal(canClearChat(chatEntry({ kind: 'validation' })), false)
  assert.equal(canClearChat(chatEntry({}, { status: 'busy' })), false)
  assert.equal(canClearChat(chatEntry({}, { status: 'starting' })), false)
  assert.equal(
    canClearChat(
      chatEntry(
        {},
        {
          permissions: [
            {
              requestId: 'r',
              toolCallId: 't',
              title: 'x',
              options: [],
              diffs: []
            }
          ]
        }
      )
    ),
    false
  )
  assert.equal(canClearChat(chatEntry({ blockedBySessionId: 'x' })), false)
  assert.equal(canClearChat(chatEntry({ reserved: true })), false)
  assert.equal(canClearChat(chatEntry({ hasInitialContext: true })), false)
  assert.equal(canClearChat(chatEntry({}, {}, true)), false)
})

test('UI revisions keep their transcript position and deletion drops all form data', () => {
  const state = createChatState()
  const snapshot = {
    catalogId: 'basic',
    sendDataModel: false,
    components: [],
    dataModel: {}
  }
  applyEnvelope(state, {
    id: 1,
    at: 1000,
    event: { type: 'ui', surfaceId: 'f', revision: 1, snapshot }
  })
  applyEnvelope(state, {
    id: 2,
    at: 2000,
    event: { type: 'message', role: 'agent', text: 'after' }
  })
  applyEnvelope(state, {
    id: 3,
    at: 3000,
    event: { type: 'ui', surfaceId: 'f', revision: 2, snapshot }
  })
  assert.equal(state.items[0]?.kind, 'ui')
  const current = state.items[0]
  applyEnvelope(state, {
    id: 4,
    at: 4000,
    event: { type: 'ui', surfaceId: 'f', revision: 1, snapshot }
  })
  assert.equal(state.items[0], current)
  applyEnvelope(state, {
    id: 5,
    at: 5000,
    event: { type: 'ui', surfaceId: 'f', revision: 3, deleted: true }
  })
  assert.deepEqual(state.items[0], {
    kind: 'ui',
    id: 'ui:f',
    surfaceId: 'f',
    revision: 3,
    deleted: true
  })
  applyEnvelope(state, { id: 6, at: 6000, event: { type: 'clear' } })
  assert.equal(state.items.length, 0)
})

test('UI update planning resets on create, missing revision and deleted forms', async () => {
  const { uiUpdatePlan, reconcileUiSurfaces } =
    await import('@/utils/agent-chat')
  const snapshot = {
    catalogId: 'basic',
    sendDataModel: false,
    components: [],
    dataModel: {}
  }
  const first = {
    kind: 'ui' as const,
    id: 'ui:f',
    surfaceId: 'f',
    revision: 1,
    snapshot
  }
  const next = {
    ...first,
    revision: 2,
    messages: [{ updateDataModel: { surfaceId: 'f', path: '/x', value: 1 } }]
  }
  assert.equal(uiUpdatePlan(first, next), 'delta')
  assert.equal(uiUpdatePlan(first, { ...next, revision: 3 }), 'snapshot')
  assert.equal(uiUpdatePlan(undefined, next), 'snapshot')
  assert.equal(uiUpdatePlan({ ...first, deleted: true }, next), 'snapshot')
  assert.equal(
    uiUpdatePlan(first, { ...next, messages: [{ createSurface: {} }] }),
    'snapshot'
  )
  assert.equal(uiUpdatePlan(first, first), 'ignore')
  const state = createChatState()
  state.items.push(first)
  reconcileUiSurfaces(state, [{ surfaceId: 'f', revision: 1, snapshot }])
  assert.equal(state.items[0], first)
  reconcileUiSurfaces(state, [])
  assert.equal(state.items.length, 0)
  reconcileUiSurfaces(state, [{ surfaceId: 'f', revision: 2, snapshot }])
  assert.equal(state.items[0]?.kind, 'ui')
  const newer = state.items[0]
  reconcileUiSurfaces(state, [{ surfaceId: 'f', revision: 1, snapshot }])
  assert.equal(state.items[0], newer)
  assert.equal('type' in newer, false)
})

test('a session state restores the context load that left the event buffer', () => {
  const state = createChatState()
  const session = {
    uiSurfaces: [],
    sessionId: 's',
    status: 'ready' as const,
    autoApprove: false,
    config: [],
    permissions: []
  }
  const turnUsage = { context: { used: 5, size: 10 } }
  applySessionState(state, {
    ...session,
    usage: { used: 6, size: 10 },
    turnUsage
  })
  assert.deepEqual(state.usage, { used: 6, size: 10 })
  assert.deepEqual(state.turnUsage, turnUsage)
  // A state of an older server has neither field.
  applySessionState(state, session)
  assert.equal(state.usage, null)
  assert.equal(state.turnUsage, null)
})
