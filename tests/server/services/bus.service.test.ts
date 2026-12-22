import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import {
  createTestDatabase,
  createFileDatabase
} from '../../../src/server/db/index.ts'
import { BusRepository } from '../../../src/server/repositories/bus.repo.ts'
import { WakeScheduler } from '../../../src/server/services/agent/wake-scheduler.ts'
import { BusService } from '../../../src/server/services/bus.service.ts'
import { createSessionRegistry } from '../../../src/server/services/agent/session-registry.ts'
import {
  BUS_HOP_LIMIT,
  BUS_PING_PONG_LIMIT,
  BUS_MAX_BODY_BYTES,
  BUS_RETENTION_MS
} from '../../../src/shared/bus/constants.ts'

async function setup(t: import('node:test').TestContext) {
  const db = createTestDatabase()
  const registry = createSessionRegistry({
    presets: [
      {
        id: 'fake',
        title: 'Fake',
        command: process.execPath,
        args: [join(import.meta.dirname, '../fixtures/fake-acp-agent.ts')],
        autoApprovesEdits: false
      }
    ],
    repositoryPath: process.cwd()
  })
  const service = new BusService(new BusRepository(db), registry)
  const a = registry.create('fake', null)
  const b = registry.create('fake', null)
  const validator = registry.create(
    'fake',
    null,
    undefined,
    undefined,
    () => ({ allow: false, reason: 'validator' }),
    'validation'
  )
  const restricted = registry.create(
    'fake',
    null,
    undefined,
    undefined,
    () => ({ allow: false, reason: 'restricted' })
  )
  t.after(() => {
    registry.closeAll()
    service.close()
    db.close()
  })
  const deadline = Date.now() + 10000
  while ([a, b, validator, restricted].some(s => s.status === 'starting')) {
    assert.ok(Date.now() < deadline)
    await delay(20)
  }
  return { db, service, registry, a, b, validator, restricted }
}

test('bus enforces visibility, byte and inbox limits, replay and complete reads without waking', async t => {
  const { service, a, b, validator, restricted } = await setup(t)
  assert.deepEqual(
    service.list(a.id).items.map(s => s.sessionId),
    [b.id]
  )
  const send = (requestId: string, body = 'hello', sessionId = b.id) =>
    service.send(a.id, { sessionId, requestId, type: 'message', body })
  assert.throws(() => send('self', 'hello', a.id), {
    code: 'GHT_BUS_SELF_MESSAGE'
  })
  assert.equal(service.count(a.id), 0)
  assert.throws(() => send('policy', '', restricted.id), {
    code: 'GHT_BUS_UNAVAILABLE'
  })
  assert.throws(() => service.pending(restricted.id), {
    code: 'GHT_BUS_UNAVAILABLE'
  })
  assert.throws(() => send('validator', '', validator.id), {
    code: 'GHT_BUS_UNAVAILABLE'
  })
  assert.throws(() => service.list(validator.id), {
    code: 'GHT_BUS_UNAVAILABLE'
  })
  assert.throws(
    () =>
      service.send(validator.id, {
        sessionId: a.id,
        requestId: 'bad',
        type: 'message',
        body: 'hi'
      }),
    { code: 'GHT_BUS_UNAVAILABLE' }
  )
  assert.throws(() => send('large', 'я'.repeat(BUS_MAX_BODY_BYTES / 2 + 1)), {
    code: 'GHT_BUS_BODY_TOO_LARGE'
  })
  const first = send('0', 'x'.repeat(BUS_MAX_BODY_BYTES))
  assert.equal(first.message.body.length, 500)
  assert.equal(send('0', 'x'.repeat(BUS_MAX_BODY_BYTES)).replayed, true)
  assert.throws(() => send('0', 'different'), {
    code: 'GHT_BUS_REQUEST_CONFLICT'
  })
  for (let i = 1; i < 100; i++) send(String(i))
  assert.throws(() => send('full'), { code: 'GHT_BUS_INBOX_FULL' })
  assert.equal(service.count(b.id), 100)
  assert.throws(() => service.read(validator.id, first.message.id), {
    code: 'GHT_BUS_UNAVAILABLE'
  })
  assert.equal(service.read(a.id, first.message.id).message.status, 'queued')
  assert.equal(service.count(b.id), 100)
  const read = service.read(b.id, first.message.uri).message
  assert.equal(read.body, 'x'.repeat(BUS_MAX_BODY_BYTES))
  assert.equal(read.status, 'delivered')
  assert.equal(service.count(b.id), 99)
  send('next')
  assert.equal(b.status, 'ready')
  assert.equal(
    b.replay(0).envelopes.some(e => e.event.type === 'user'),
    false
  )
})

test('close marks queued messages undeliverable; retention starts at completion', async t => {
  const { service, registry, a, b } = await setup(t)
  const { message } = service.send(a.id, {
    sessionId: b.id,
    requestId: 'close',
    type: 'done',
    body: 'hi'
  })
  service.cleanup(Date.now() + BUS_RETENTION_MS + 1000)
  assert.equal(service.repository.get(message.id)?.status, 'queued')
  registry.close(b.id)
  assert.equal(service.repository.get(message.id)?.status, 'undeliverable')
  assert.ok(service.repository.get(message.id)?.deliveredAt)
  service.cleanup(Date.now() + BUS_RETENTION_MS + 1000)
  assert.equal(service.repository.get(message.id), undefined)
})

test('file persistence retains queued envelopes and recovery only completes missing recipients', t => {
  const root = mkdtempSync(join(tmpdir(), 'ght-bus-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const path = join(root, 'bus.db')
  let db = createFileDatabase(path)
  let repo = new BusRepository(db)
  const input = {
    id: 'persisted',
    seq: 0,
    senderSessionId: 'a',
    recipientSessionId: 'b',
    type: 'message' as const,
    chainId: 'chain',
    causationId: null,
    hop: 0,
    body: 'hello',
    bodyBytes: 5,
    status: 'queued' as const,
    requestId: 'persisted',
    askExpiresAt: null,
    askId: null,
    createdAt: new Date().toISOString(),
    deliveredAt: null
  }
  const stored = repo.insert(input)
  db.close()
  db = createFileDatabase(path)
  t.after(() => db.close())
  repo = new BusRepository(db)
  assert.deepEqual(repo.get(input.id), stored)
  repo.recover(['b'], new Date().toISOString())
  assert.equal(repo.get(input.id)?.status, 'queued')
  repo.recover([], new Date().toISOString())
  assert.equal(repo.get(input.id)?.status, 'undeliverable')
})

async function waitFor(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 10000
  while (!check()) {
    assert.ok(Date.now() < deadline, 'Timed out waiting for inbox delivery')
    await delay(20)
  }
}

test('scheduler wakes after a busy turn, skips terminal types and delivers each envelope once', async t => {
  const { service, a, b } = await setup(t)
  const errors: unknown[] = []
  const wake = new WakeScheduler(service, error => errors.push(error))
  t.after(() => wake.close())
  const send = (requestId: string, type: 'message' | 'done') =>
    service.send(a.id, { sessionId: b.id, requestId, type, body: 'hello' })
  const terminal = send('terminal', 'done').message
  await delay(20)
  assert.equal(b.status, 'ready')
  b.prompt([{ type: 'text', text: 'echo:previous turn' }], {
    text: 'previous turn'
  })
  const received = send('message', 'message').message
  assert.equal(service.repository.get(received.id)?.status, 'queued')
  await waitFor(
    () =>
      b.status === 'ready' &&
      service.repository.get(received.id)?.status === 'delivered'
  )
  assert.equal(service.repository.get(terminal.id)?.status, 'queued')
  assert.equal(send('message', 'message').replayed, true)
  wake.schedule(b.id)
  await delay(20)
  const events = b.replay(0).envelopes.map(envelope => envelope.event.type)
  assert.equal(events.filter(type => type === 'bus-turn').length, 1)
  assert.ok(events.indexOf('stop') < events.indexOf('bus-turn'))
  assert.deepEqual(errors, [])
})

test('cancel pauses inbox delivery and the next user prompt runs before the queued turn', async t => {
  const { service, a, b } = await setup(t)
  const wake = new WakeScheduler(service, error => assert.fail(String(error)))
  t.after(() => wake.close())
  b.prompt([{ type: 'text', text: 'slow' }], { text: 'slow' })
  const { message } = service.send(a.id, {
    sessionId: b.id,
    requestId: 'paused',
    type: 'message',
    body: 'queued'
  })
  await b.cancel()
  await waitFor(() => b.status === 'ready')
  assert.equal(b.state().busPaused, true)
  assert.equal(service.repository.get(message.id)?.status, 'queued')
  const oldChain = b.busChainId
  b.prompt([{ type: 'text', text: 'echo:user first' }], { text: 'user first' })
  assert.notEqual(b.busChainId, oldChain)
  assert.equal(b.busCause, undefined)
  assert.equal(b.state().busPaused, false)
  assert.equal(service.repository.get(message.id)?.status, 'queued')
  await waitFor(
    () =>
      b.status === 'ready' &&
      service.repository.get(message.id)?.status === 'delivered'
  )
})

test('guard stops an alternating pair, resets on approval and changes pair at a third participant', async t => {
  const { service, a, b, registry } = await setup(t)
  const c = registry.create('fake', null)
  await waitFor(() => c.status === 'ready')
  const wake = new WakeScheduler(service, error => assert.fail(String(error)))
  t.after(() => wake.close())
  const send = (from: typeof a, to: typeof a, requestId: string) =>
    service.send(from.id, {
      sessionId: to.id,
      requestId,
      type: 'message',
      body: 'hello'
    }).message
  for (let index = 0; index < BUS_PING_PONG_LIMIT - 1; index++) {
    const [from, to] = index % 2 === 0 ? [a, b] : [b, a]
    const message = send(from, to, String(index))
    await waitFor(() => to.status === 'ready' && to.busCause?.id === message.id)
  }
  const stopped = send(a, b, 'stopped')
  await waitFor(() => b.state().busStops?.[0]?.reason === 'ping_pong')
  assert.equal(service.repository.get(stopped.id)?.status, 'queued')
  assert.equal(b.status, 'ready')
  assert.equal(wake.answer(b, stopped.chainId, true), true)
  await waitFor(() => b.status === 'ready' && b.busCause?.id === stopped.id)
  assert.equal(service.repository.effectiveHop(stopped), 0)
  assert.equal(service.repository.chain(stopped.chainId)?.pairTurns, 0)
  const reply = send(b, a, 'after-reset')
  assert.equal(reply.hop, 1)
  await waitFor(() => a.status === 'ready' && a.busCause?.id === reply.id)
  const third = send(a, c, 'third')
  assert.equal(service.repository.chain(third.chainId)?.pairTurns, 1)
  await waitFor(() => c.status === 'ready' && c.busCause?.id === third.id)
})

test('hop 25 leaves the envelope queued and No pauses waking', async t => {
  const { service, a, b } = await setup(t)
  const wake = new WakeScheduler(service, error => assert.fail(String(error)))
  t.after(() => wake.close())
  a.busCause = {
    id: 'previous',
    chainId: a.busChainId,
    seq: 1,
    hop: BUS_HOP_LIMIT - 1
  }
  const { message } = service.send(a.id, {
    sessionId: b.id,
    requestId: 'last-hop',
    type: 'message',
    body: 'hello'
  })
  await waitFor(() => b.state().busStops?.[0]?.reason === 'hop_limit')
  assert.equal(message.hop, BUS_HOP_LIMIT)
  assert.equal(b.status, 'ready')
  assert.equal(service.repository.get(message.id)?.status, 'queued')
  assert.equal(wake.answer(b, message.chainId, false), true)
  assert.equal(b.state().busPaused, true)
  await delay(20)
  assert.deepEqual(b.state().busStops, [])
  assert.equal(service.repository.get(message.id)?.status, 'queued')
  service.send(a.id, {
    sessionId: b.id,
    requestId: 'while-paused',
    type: 'message',
    body: 'hello'
  })
  await delay(20)
  assert.deepEqual(b.state().busStops, [])
  b.setBusWakeState(false)
  wake.schedule(b.id)
  await waitFor(() => b.state().busStops?.[0]?.chainId === message.chainId)
})

test('a lifecycle event continues the recipient chain and stops at the hop limit', async t => {
  const { service, b } = await setup(t)
  const wake = new WakeScheduler(service, error => assert.fail(String(error)))
  t.after(() => wake.close())
  b.busCause = {
    id: 'previous',
    chainId: b.busChainId,
    seq: 1,
    hop: BUS_HOP_LIMIT - 1
  }
  service.enqueueLifecycle(b.id, 'artifact-validation:pass', 'v', 's', 'pass')
  const [queued] = service.repository.pending(b.id)
  assert.equal(queued?.chainId, b.busChainId)
  assert.equal(queued?.hop, BUS_HOP_LIMIT)
  await waitFor(() => b.state().busStops?.[0]?.reason === 'hop_limit')
  assert.equal(service.repository.get(queued.id)?.status, 'queued')
  assert.equal(b.status, 'ready')
})

test('a user decision starts a new chain and keeps a pause', async t => {
  const { service, b } = await setup(t)
  b.busCause = {
    id: 'previous',
    chainId: b.busChainId,
    seq: 1,
    hop: BUS_HOP_LIMIT - 1
  }
  b.setBusWakeState(true)
  const wake = new WakeScheduler(service, error => assert.fail(String(error)))
  t.after(() => wake.close())
  for (const state of ['authorized', 'revoked']) {
    service.enqueueLifecycle(
      b.id,
      `artifact-action:${state}`,
      `action-${state}`,
      's',
      state
    )
  }
  const queued = service.repository.pending(b.id)
  assert.deepEqual(
    queued.map(message => message.hop),
    [1, 1]
  )
  assert.ok(queued.every(message => message.chainId !== b.busChainId))
  assert.notEqual(queued[0].chainId, queued[1].chainId)
  assert.ok(queued.every(message => message.causationId === null))
  await delay(20)
  // The decision is not a resume: the paused chat keeps the events queued.
  assert.equal(b.state().busPaused, true)
  assert.equal(b.status, 'ready')
  assert.equal(service.count(b.id), 2)
})

test('a failed delivery turn returns the messages to the queue and pauses', async t => {
  const { service, a, b } = await setup(t)
  const wake = new WakeScheduler(service, error => assert.fail(String(error)))
  t.after(() => wake.close())
  const { message } = service.send(a.id, {
    sessionId: b.id,
    requestId: 'fails',
    type: 'message',
    body: 'fail-turn'
  })
  await waitFor(() => b.busCause?.id === message.id)
  await waitFor(() => b.status === 'ready' && b.state().busPaused === true)
  assert.equal(service.repository.get(message.id)?.status, 'queued')
  assert.equal(service.count(b.id), 1)
  await delay(20)
  // The pause stops a loop of failed turns.
  assert.equal(b.status, 'ready')
  const events = b.replay(0).envelopes.map(envelope => envelope.event)
  assert.equal(events.filter(event => event.type === 'bus-turn').length, 1)
})

test('cancel of an idle chat does not pause delivery', async t => {
  const { b } = await setup(t)
  await b.cancel()
  assert.equal(b.state().busPaused, false)
})

test('a blocked handoff source leaves the bus until its successor ends', async t => {
  const { service, a, b } = await setup(t)
  assert.deepEqual(service.list(a.id).items[0]?.templateId, null)
  b.setBlockedBy(a.id)
  assert.deepEqual(service.list(a.id).items, [])
  assert.throws(
    () =>
      service.send(a.id, {
        sessionId: b.id,
        requestId: 'blocked',
        type: 'message',
        body: 'hello'
      }),
    { code: 'GHT_BUS_UNAVAILABLE' }
  )
  b.setBlockedBy(undefined)
  assert.deepEqual(
    service.list(a.id).items.map(item => item.sessionId),
    [b.id]
  )
})

test('ask reply wakes the sender, is recipient-only, single-use and idempotent', async t => {
  const { service, a, b, registry } = await setup(t)
  const wake = new WakeScheduler(service, error => assert.fail(String(error)))
  t.after(() => wake.close())
  const input = { sessionId: b.id, requestId: 'ask', body: 'question' }
  const ask = service.ask(a.id, input).message
  assert.equal(ask.type, 'ask')
  assert.equal(ask.askState, 'waiting')
  assert.equal(service.ask(a.id, input).replayed, true)
  assert.throws(() => service.ask(a.id, { ...input, timeoutMs: 1 }), {
    code: 'GHT_BUS_REQUEST_CONFLICT'
  })
  await waitFor(() => b.status === 'ready' && b.busCause?.id === ask.id)
  assert.throws(
    () =>
      service.reply(a.id, {
        askId: ask.id,
        requestId: 'wrong',
        body: 'answer'
      }),
    { code: 'GHT_BUS_ASK_CLOSED' }
  )
  const replyInput = { askId: ask.id, requestId: 'reply', body: 'answer' }
  const reply = service.reply(b.id, replyInput)
  assert.equal(reply.message.causationId, ask.id)
  assert.equal(reply.message.chainId, ask.chainId)
  assert.equal(reply.message.hop, ask.hop + 1)
  assert.equal(service.repository.get(ask.id)?.askState, 'answered')
  assert.deepEqual(service.reply(b.id, replyInput), {
    ...reply,
    replayed: true
  })
  assert.throws(
    () => service.reply(b.id, { ...replyInput, requestId: 'second' }),
    { code: 'GHT_BUS_ASK_CLOSED' }
  )
  assert.throws(() => service.reply(b.id, { ...replyInput, body: 'changed' }), {
    code: 'GHT_BUS_REQUEST_CONFLICT'
  })
  await waitFor(
    () => a.status === 'ready' && a.busCause?.id === reply.message.id
  )
  registry.close(a.id)
  assert.equal(service.reply(b.id, replyInput).replayed, true)
})

test('ask timeout stays queued during pause, then wakes on delivery', async t => {
  const { service, a, b } = await setup(t)
  const wake = new WakeScheduler(service, error => assert.fail(String(error)))
  t.after(() => wake.close())
  a.setBusWakeState(true)
  const ask = service.ask(a.id, {
    sessionId: b.id,
    requestId: 'timeout',
    body: '?',
    timeoutMs: 30
  }).message
  await waitFor(() => service.repository.get(ask.id)?.askState === 'expired')
  const timeout = service.repository
    .pending(a.id)
    .find(message => message.type === 'ask_timeout')!
  assert.equal(timeout.askId, ask.id)
  assert.equal(timeout.causationId, ask.id)
  assert.equal(timeout.hop, ask.hop + 1)
  assert.equal(a.busCause, undefined)
  assert.throws(
    () =>
      service.reply(b.id, { askId: ask.id, requestId: 'late', body: 'late' }),
    { code: 'GHT_BUS_ASK_CLOSED' }
  )
  a.setBusWakeState(false)
  wake.schedule(a.id)
  await waitFor(() => a.status === 'ready' && a.busCause?.id === timeout.id)
})

test('ask timeout removes the question from the recipient inbox', async t => {
  const { service, a, b } = await setup(t)
  const ask = service.ask(a.id, {
    sessionId: b.id,
    requestId: 'expire-inbox',
    body: '?',
    timeoutMs: 30
  }).message
  assert.equal(service.count(b.id), 1)
  await waitFor(() => service.repository.get(ask.id)?.askState === 'expired')
  assert.equal(service.repository.get(ask.id)?.status, 'undeliverable')
  assert.equal(service.count(b.id), 0)
})

test('reply from the pending list closes delivery of the question', async t => {
  const { service, a, b } = await setup(t)
  const ask = service.ask(a.id, {
    sessionId: b.id,
    requestId: 'pending',
    body: '?'
  }).message
  assert.equal(service.pending(b.id).items[0]?.id, ask.id)
  service.reply(b.id, { askId: ask.id, requestId: 'answer', body: '!' })
  assert.equal(service.repository.get(ask.id)?.status, 'delivered')
  assert.equal(service.count(b.id), 0)
})

test('asker close closes its questions and the recipient cannot answer', async t => {
  const { service, a, b, registry } = await setup(t)
  const unread = service.ask(a.id, {
    sessionId: b.id,
    requestId: 'gone',
    body: '?',
    timeoutMs: 30
  }).message
  const read = service.ask(a.id, {
    sessionId: b.id,
    requestId: 'seen',
    body: '?'
  }).message
  service.read(b.id, read.id)
  registry.close(a.id)
  const closed = service.repository.get(unread.id)
  assert.equal(closed?.askState, 'sender_closed')
  assert.equal(closed?.status, 'undeliverable')
  assert.equal(service.repository.get(read.id)?.askState, 'sender_closed')
  assert.equal(service.repository.get(read.id)?.status, 'delivered')
  assert.equal(service.count(b.id), 0)
  assert.equal(service.repository.waitingAsks(a.id), 0)
  assert.throws(
    () => service.reply(b.id, { askId: read.id, requestId: 'late', body: '!' }),
    { code: 'GHT_BUS_ASK_CLOSED' }
  )
  // The closed question has no deadline, so no timeout notification appears.
  await delay(60)
  assert.equal(
    service.repository.byRequest('system', `ask:${unread.id}`),
    undefined
  )
})

test('recipient close completes open asks exactly once', async t => {
  const { service, a, b, registry } = await setup(t)
  const ask = service.ask(a.id, {
    sessionId: b.id,
    requestId: 'closed',
    body: '?'
  }).message
  service.read(b.id, ask.id)
  registry.close(b.id)
  assert.equal(service.repository.get(ask.id)?.askState, 'recipient_closed')
  assert.equal(
    service.repository
      .pending(a.id)
      .filter(message => message.type === 'recipient_closed').length,
    1
  )
  service.recover()
  assert.equal(
    service.repository
      .pending(a.id)
      .filter(message => message.type === 'recipient_closed').length,
    1
  )
})

test('recovery reloads persisted deadlines and closes missing recipients', async t => {
  const { service, a, b, registry } = await setup(t)
  // Database reopen must not consume the question's remaining lifetime.
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  const root = mkdtempSync(join(tmpdir(), 'ght-ask-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const path = join(root, 'bus.db')
  const overdue = service.ask(a.id, {
    sessionId: b.id,
    requestId: 'overdue',
    body: '?'
  }).message
  const future = service.ask(a.id, {
    sessionId: b.id,
    requestId: 'future',
    body: '?'
  }).message
  const missing = service.ask(a.id, {
    sessionId: b.id,
    requestId: 'missing',
    body: '?'
  }).message
  let db = createFileDatabase(path)
  let repo = new BusRepository(db)
  repo.insert({
    ...overdue,
    askExpiresAt: new Date(Date.now() - 100).toISOString()
  })
  repo.insert({
    ...future,
    askExpiresAt: new Date(Date.now() + 100).toISOString()
  })
  repo.insert({ ...missing, recipientSessionId: 'missing-session' })
  db.close()
  db = createFileDatabase(path)
  repo = new BusRepository(db)
  const recovered = new BusService(repo, registry)
  t.after(() => {
    recovered.close()
    db.close()
  })
  recovered.recover()
  assert.equal(repo.get(overdue.id)?.askState, 'expired')
  assert.equal(repo.get(missing.id)?.askState, 'recipient_closed')
  assert.equal(repo.get(future.id)?.askState, 'waiting')
  t.mock.timers.tick(99)
  assert.equal(repo.get(future.id)?.askState, 'waiting')
  t.mock.timers.tick(1)
  assert.equal(repo.get(future.id)?.askState, 'expired')
  assert.equal(
    repo.pending(a.id).filter(message => message.type === 'ask_timeout').length,
    2
  )
})

test('a delayed reply cannot rewind the question chain or bypass its guard', async t => {
  const { service, a, b } = await setup(t)
  const ask = service.ask(a.id, {
    sessionId: b.id,
    requestId: 'old-question',
    body: '?'
  }).message
  service.repository.saveChain(
    ask.chainId,
    {
      hop: BUS_HOP_LIMIT - 1,
      pairA: a.id,
      pairB: b.id,
      pairTurns: 1,
      reason: null
    },
    new Date().toISOString()
  )
  const reply = service.reply(b.id, {
    askId: ask.id,
    requestId: 'late-answer',
    body: 'answer'
  }).message
  assert.equal(reply.hop, BUS_HOP_LIMIT)
  assert.equal(service.repository.chain(ask.chainId)?.reason, 'hop_limit')
  const wake = new WakeScheduler(service, error => assert.fail(String(error)))
  t.after(() => wake.close())
  wake.schedule(a.id)
  await waitFor(() => a.state().busStops?.[0]?.reason === 'hop_limit')
  assert.equal(service.repository.get(reply.id)?.status, 'queued')
})

test('recovery closes questions of absent askers once', async t => {
  const { service, a, b, registry } = await setup(t)
  const ask = service.ask(a.id, {
    sessionId: b.id,
    requestId: 'restart',
    body: '?'
  }).message
  service.close()
  registry.closeAll()
  const recovered = new BusService(service.repository, registry)
  t.after(() => recovered.close())
  recovered.recover()
  const closed = service.repository.get(ask.id)
  assert.equal(closed?.askState, 'sender_closed')
  assert.equal(closed?.status, 'undeliverable')
  // Nobody can read a notification, so recovery creates none.
  assert.equal(
    service.repository.byRequest('system', `ask:${ask.id}`),
    undefined
  )
  recovered.recover()
  assert.equal(service.repository.get(ask.id)?.askState, 'sender_closed')
})
