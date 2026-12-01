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
import { BusService } from '../../../src/server/services/bus.service.ts'
import { createSessionRegistry } from '../../../src/server/services/agent/session-registry.ts'
import {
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
