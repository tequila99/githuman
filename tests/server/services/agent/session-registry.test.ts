import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { MAX_AGENT_SESSIONS } from '../../../../src/shared/agents/constants.ts'
import {
  createSessionRegistry,
  startsWithAutoApprove,
  type AgentStreamMessage
} from '../../../../src/server/services/agent/session-registry.ts'
import type { JournalProvenance } from '../../../../src/shared/task-journal/types.ts'
import { localPiLaunch } from '../../../../src/server/adapters/pi-acp/launch.ts'
import { ARTIFACT_MCP_SERVER_NAME } from '../../../../src/shared/artifacts/mcp-constants.ts'
import type { AgentPreset } from '../../../../src/shared/agents/types.ts'

const preset: AgentPreset = {
  id: 'fake',
  title: 'Fake',
  command: process.execPath,
  args: [join(import.meta.dirname, '../../fixtures/fake-acp-agent.ts')],
  autoApprovesEdits: false
}

async function untilReady(
  registry: ReturnType<typeof createSessionRegistry>,
  id: string
) {
  const deadline = Date.now() + 10_000
  while (registry.get(id)?.status === 'starting') {
    assert.ok(Date.now() < deadline, 'session did not start')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

async function untilIdle(session: { status: string }) {
  const deadline = Date.now() + 10_000
  while (session.status === 'busy') {
    assert.ok(Date.now() < deadline, 'turn did not finish')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

test('a subscriber that fell behind the buffer is told about the gap, then gets what is left in order', async t => {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd(),
    bufferLimit: 4
  })
  t.after(() => registry.closeAll())
  const session = registry.create('fake', null)
  await untilReady(registry, session.id)
  session.prompt([{ type: 'text', text: 'hello' }], { text: 'hello' })
  const deadline = Date.now() + 10_000
  while (session.status !== 'ready' || session.replay(0).envelopes.length < 4) {
    assert.ok(Date.now() < deadline)
    await new Promise(resolve => setTimeout(resolve, 20))
  }

  const seen: AgentStreamMessage[] = []
  const unsubscribe = registry.subscribe(m => seen.push(m), 1)
  unsubscribe()
  assert.deepEqual(seen[0], { type: 'gap', sessionId: session.id })
  // The state follows the gap marker and precedes every replayed event.
  assert.equal(seen[1]?.type, 'state')
  assert.equal(
    seen.findIndex(m => m.type === 'event'),
    2
  )
  const ids = seen.flatMap(m => (m.type === 'event' ? [m.envelope.id] : []))
  assert.equal(ids.length, 4, 'only the buffer limit survives')
  assert.deepEqual(
    ids,
    [...ids].sort((a, b) => a - b)
  )

  // Nothing was lost for a subscriber that is up to date: no gap marker.
  const current: AgentStreamMessage[] = []
  registry.subscribe(m => current.push(m), ids.at(-1))()
  assert.deepEqual(current, [])

  // A new client (no Last-Event-ID) gets the state even without a gap.
  const fresh: AgentStreamMessage[] = []
  registry.subscribe(m => fresh.push(m))()
  const state = fresh.find(m => m.type === 'state')
  assert.ok(state?.type === 'state')
  assert.equal(state.state.status, 'ready')
  assert.ok(state.state.config.length > 0, 'settings survive the eviction')
  assert.equal(
    fresh.some(m => m.type === 'gap'),
    false
  )
})

test('events carry the server time and replay keeps it', async t => {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  const before = Date.now()
  const session = registry.create('fake', null)
  await untilReady(registry, session.id)
  session.prompt([{ type: 'text', text: 'hello' }], { text: 'hello' })
  await untilIdle(session)
  const after = Date.now()
  const original = session.replay(0).envelopes
  assert.ok(original.length > 0)
  for (const envelope of original) {
    assert.equal(typeof envelope.at, 'number')
    assert.ok(envelope.at >= before && envelope.at <= after)
  }

  await new Promise(resolve => setTimeout(resolve, 20))
  const replayed = session.replay(0).envelopes
  assert.deepEqual(
    replayed.map(envelope => envelope.at),
    original.map(envelope => envelope.at)
  )

  const seen: AgentStreamMessage[] = []
  registry.subscribe(message => seen.push(message))()
  const forwarded = seen.flatMap(message =>
    message.type === 'event' ? [message.envelope] : []
  )
  assert.deepEqual(
    forwarded.map(envelope => ({ id: envelope.id, at: envelope.at })),
    original.map(envelope => ({ id: envelope.id, at: envelope.at }))
  )
})

test('replay merges the buffers of several sessions by id', async t => {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  const a = registry.create('fake', null, 'a')
  const b = registry.create('fake', null, 'b')
  await untilReady(registry, a.id)
  await untilReady(registry, b.id)

  const seen: AgentStreamMessage[] = []
  registry.subscribe(m => seen.push(m))()
  const ids = seen.flatMap(m => (m.type === 'event' ? [m.envelope.id] : []))
  assert.ok(ids.length >= 4)
  assert.deepEqual(
    ids,
    [...ids].sort((x, y) => x - y)
  )
  assert.deepEqual(
    new Set(
      seen.flatMap(m => (m.type === 'event' ? [m.envelope.sessionId] : []))
    ),
    new Set([a.id, b.id])
  )
})

test('the state lists the requests still waiting and the auto-approve switch', async t => {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  const session = registry.create('fake', null)
  await untilReady(registry, session.id)
  session.setAutoApprove(true)
  session.setAutoApprove(false)
  session.prompt([{ type: 'text', text: 'edit' }], { text: 'edit' })
  const deadline = Date.now() + 10_000
  while (session.state().permissions.length === 0) {
    assert.ok(Date.now() < deadline)
    await new Promise(resolve => setTimeout(resolve, 20))
  }

  const state = session.state()
  assert.equal(state.status, 'busy')
  assert.equal(state.autoApprove, false)
  assert.equal(state.permissions[0]?.diffs[0]?.path, '/repo/a.txt')
})

test('a retired session gives its slot to a new chat, the oldest first', t => {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  const sessions = Array.from({ length: MAX_AGENT_SESSIONS }, () =>
    registry.create('fake', null)
  )
  assert.throws(() => registry.create('fake', null), /At most/)
  registry.retire(sessions[2].id)
  registry.retire(sessions[1].id)
  const next = registry.create('fake', null)
  // The first retired session goes, not the lowest index.
  assert.equal(registry.get(sessions[2].id), undefined)
  assert.ok(registry.get(sessions[1].id))
  assert.ok(registry.get(next.id))
  assert.equal(registry.list().length, MAX_AGENT_SESSIONS)
})

test('retire revokes the session: its open artifact requests close and the list marks it', t => {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  const session = registry.create('fake', null)
  let closed = 0
  registry.trackArtifactRequest(session.id, () => closed++)
  assert.equal(registry.list()[0]?.retired, undefined)
  registry.retire(session.id)
  // revoke() closes tracked requests and drops the key, but keeps the session open.
  assert.equal(closed, 1)
  assert.ok(registry.get(session.id))
  assert.equal(registry.list()[0]?.retired, true)
})

test('journal callback captures events independently of replay', async t => {
  const captured: {
    turnId: string
    event: unknown
    provenance?: JournalProvenance
  }[] = []
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd(),
    bufferLimit: 1,
    onJournalEvent: (turn, _eventId, event, _redact, provenance) =>
      captured.push({ turnId: turn.turnId, event, provenance })
  })
  t.after(() => registry.closeAll())
  const session = registry.create('fake', null)
  await untilReady(registry, session.id)
  session.prompt([{ type: 'text', text: 'hello' }], { text: 'hello' })
  const deadline = Date.now() + 10000
  while (session.status === 'busy') {
    assert.ok(Date.now() < deadline)
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.ok(
    captured.every(
      row =>
        row.provenance?.agentName === 'Fake' && row.provenance.model === 'm1'
    )
  )
  assert.ok(
    captured.every(
      row => !('prompt' in row.provenance!) && !('response' in row.provenance!)
    )
  )
  assert.ok(captured.length > session.replay(0).envelopes.length)
  assert.equal(new Set(captured.map(row => row.turnId)).size, 1)
  assert.ok(
    captured.some(row => (row.event as { type: string }).type === 'request')
  )
  assert.ok(
    captured.some(row => (row.event as { type: string }).type === 'message')
  )
})

test('trajectory records automatic permission request before its answer and tool outcome', async t => {
  const captured: string[] = []
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd(),
    onJournalEvent: (_turn, _eventId, event) =>
      captured.push(JSON.stringify(event))
  })
  t.after(() => registry.closeAll())
  const session = registry.create('fake', null)
  await untilReady(registry, session.id)
  session.setAutoApprove(true)
  session.prompt([{ type: 'text', text: 'edit' }], { text: 'edit' })
  const deadline = Date.now() + 10000
  while (session.status === 'busy') {
    assert.ok(Date.now() < deadline)
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  const request = captured.findIndex(row => row.includes('"type":"permission"'))
  const approved = captured.findIndex(row =>
    row.includes('"type":"auto-approved"')
  )
  const answer = captured.findIndex(row =>
    row.includes('"type":"permission_answer"')
  )
  assert.ok(request >= 0 && approved > request && answer > approved)
  assert.ok(captured.some(row => row.includes('"status":"completed"')))
  const count = captured.length
  const validator = registry.create(
    'fake',
    null,
    undefined,
    undefined,
    undefined,
    'validation'
  )
  await untilReady(registry, validator.id)
  validator.prompt([{ type: 'text', text: 'hello' }], { text: 'hello' })
  while (validator.status === 'busy') {
    assert.ok(Date.now() < deadline)
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.equal(captured.length, count)
})

test('only a trusted local pi launch for an ordinary chat starts with auto-approve', () => {
  const pi = { ...preset, id: 'pi', ...localPiLaunch(), env: { TEST: '1' } }
  assert.equal(startsWithAutoApprove(pi), true)
  assert.equal(startsWithAutoApprove({ ...pi, command: 'pi' }), false)
  assert.equal(startsWithAutoApprove({ ...pi, args: [] }), false)
  assert.equal(startsWithAutoApprove(pi, undefined, 'validation'), false)
  assert.equal(
    startsWithAutoApprove(pi, () => ({ allow: true, reason: 'test' })),
    false
  )
  assert.equal(startsWithAutoApprove(preset), false)
})

test('the chat registry supplies only the GitHuman artifact MCP server', async t => {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd(),
    artifactUrl: () => 'http://127.0.0.1:3847'
  })
  t.after(() => registry.closeAll())
  const agent = registry.create(preset.id, null)
  assert.equal(agent.info().autoApprove, false)
  await untilReady(registry, agent.id)
  const text = 'mcp-server-names'
  agent.prompt([{ type: 'text', text }], { text })
  await untilIdle(agent)
  const messages = agent
    .replay(0)
    .envelopes.flatMap(({ event }) =>
      event.type === 'message' ? [event.text] : []
    )
  assert.deepEqual(messages, [JSON.stringify([ARTIFACT_MCP_SERVER_NAME])])
})

test('closing a handoff successor emits closure before restoring source auto-approve', t => {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  const source = registry.create(preset.id, null)
  const successor = registry.create(preset.id, null)
  source.setAutoApprove(true)
  source.setBlockedBy(successor.id)

  const events: Extract<AgentStreamMessage, { type: 'event' }>['envelope'][] =
    []
  const unsubscribe = registry.subscribe(message => {
    if (message.type === 'event') events.push(message.envelope)
  })
  events.length = 0
  assert.equal(registry.close(successor.id), true)
  unsubscribe()

  const [closure, restored] = events
  assert.equal(closure?.sessionId, successor.id)
  assert.equal(closure?.event.type, 'status')
  assert.equal(restored?.sessionId, source.id)
  assert.deepEqual(restored?.event, { type: 'auto-approve', enabled: true })
  assert.ok(closure.id < restored.id)
  assert.equal(source.state().autoApprove, true)
})

test('a wiki session is hidden from the client but a validation session is not (ADR 0158)', t => {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  const chat = registry.create('fake', null)
  const wiki = registry.create(
    'fake',
    null,
    undefined,
    undefined,
    undefined,
    'wiki'
  )
  const validation = registry.create(
    'fake',
    null,
    undefined,
    undefined,
    undefined,
    'validation'
  )
  assert.equal(registry.isListed(chat.id), true)
  assert.equal(registry.isListed(wiki.id), false)
  // `--debug-validation` keeps a validator open for the user to inspect.
  assert.equal(registry.isListed(validation.id), true)
  assert.equal(registry.isListed('unknown'), false)
  assert.deepEqual(
    registry
      .list()
      .map(item => item.id)
      .sort(),
    [chat.id, validation.id].sort()
  )
})

test('server code still gets the messages of a wiki session, but the list signal is not sent', async t => {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  const received: AgentStreamMessage[] = []
  registry.subscribe(message => received.push(message))
  const wiki = registry.create(
    'fake',
    null,
    undefined,
    undefined,
    undefined,
    'wiki'
  )
  await untilReady(registry, wiki.id)
  assert.ok(
    received.some(m => m.type === 'event' && m.envelope.sessionId === wiki.id),
    'a subscriber of the registry sees the events of the wiki session'
  )
  registry.close(wiki.id)
  assert.ok(
    received.some(
      m =>
        m.type === 'event' &&
        m.envelope.sessionId === wiki.id &&
        m.envelope.event.type === 'status' &&
        m.envelope.event.status === 'closed'
    ),
    'BusService needs the closed event of every session'
  )
  assert.equal(
    received.filter(m => m.type === 'sessions').length,
    0,
    'creating and closing a wiki session does not change the list'
  )
})

test('the list signal is sent when a listed session opens and closes', t => {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  let signals = 0
  registry.subscribe(message => {
    if (message.type === 'sessions') signals++
  })
  const chat = registry.create('fake', null)
  assert.equal(signals, 1)
  registry.close(chat.id)
  // The closed event and the close call each send the signal, as before ADR 0158.
  assert.ok(signals > 1)
})

// Helpers of the client message filter tests: only the listed session is 'chat'.
const envelope = (sessionId: string) =>
  ({
    id: 1,
    sessionId,
    event: { type: 'status', status: 'ready' }
  }) as unknown as AgentStreamMessage extends { envelope: infer E } ? E : never
const state = (sessionId: string) =>
  ({ sessionId }) as unknown as Extract<
    AgentStreamMessage,
    { type: 'state' }
  >['state']

test('the client message filter drops event, state and gap of unlisted sessions only', t => {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  const chat = registry.create('fake', null)
  const wiki = registry.create(
    'fake',
    null,
    undefined,
    undefined,
    undefined,
    'wiki'
  )
  assert.equal(
    registry.isClientMessage({ type: 'event', envelope: envelope(chat.id) }),
    true
  )
  assert.equal(
    registry.isClientMessage({ type: 'event', envelope: envelope(wiki.id) }),
    false
  )
  assert.equal(
    registry.isClientMessage({ type: 'gap', sessionId: chat.id }),
    true
  )
  assert.equal(
    registry.isClientMessage({ type: 'gap', sessionId: wiki.id }),
    false
  )
  assert.equal(
    registry.isClientMessage({ type: 'state', state: state(chat.id) }),
    true
  )
  assert.equal(
    registry.isClientMessage({ type: 'state', state: state(wiki.id) }),
    false
  )
  assert.equal(registry.isClientMessage({ type: 'sessions' }), true)
  assert.equal(registry.isClientMessage({ type: 'artifact-actions' }), true)
})

test('replay after a connect hands the state and the events of a wiki session to the subscriber, which the route then filters', async t => {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  const chat = registry.create('fake', null)
  const wiki = registry.create(
    'fake',
    null,
    undefined,
    undefined,
    undefined,
    'wiki'
  )
  await untilReady(registry, chat.id)
  await untilReady(registry, wiki.id)
  for (const afterId of [0, 1]) {
    const seen: AgentStreamMessage[] = []
    const stop = registry.subscribe(message => {
      if (registry.isClientMessage(message)) seen.push(message)
    }, afterId)
    stop()
    const sessionIds = new Set(
      seen.flatMap(m =>
        m.type === 'event'
          ? [m.envelope.sessionId]
          : m.type === 'state'
            ? [m.state.sessionId]
            : []
      )
    )
    assert.equal(sessionIds.has(wiki.id), false, `afterId ${afterId}`)
    if (afterId === 0) {
      assert.equal(sessionIds.has(chat.id), true)
    }
  }
})
