import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import { createEventBus } from '../../../src/server/event-bus.ts'
import { WikiService } from '../../../src/server/services/wiki/wiki.service.ts'
import { WikiOperationsService } from '../../../src/server/services/wiki/wiki-operations.service.ts'
import { NotesService } from '../../../src/server/services/notes.service.ts'
import { AgentTemplateService } from '../../../src/server/services/agent-template.service.ts'
import { WikiIngestRepository } from '../../../src/server/repositories/wiki-ingest.repo.ts'
import { WikiQueryRepository } from '../../../src/server/repositories/wiki-query.repo.ts'
import type { BusService } from '../../../src/server/services/bus.service.ts'
import type { AgentSessionRegistry } from '../../../src/server/services/agent/session-registry.ts'
import type { AgentSession } from '../../../src/server/services/agent/agent-session.ts'
import { DEFAULT_LIBRARIAN_ROLE } from '../../../src/shared/agent-templates/constants.ts'
import {
  WIKI_ANSWER_MAX_BYTES,
  WIKI_ANSWER_TTL_MS,
  WIKI_QUERY_OUTBOX_RETRY_MS
} from '../../../src/shared/wiki/constants.ts'

const PRESET = {
  id: 'test',
  title: 'Test',
  available: true
} as never

function stubRegistry() {
  const sessions = new Map<string, AgentSession>()
  const prompts: string[] = []
  const registry = {
    listPresets: () => [PRESET],
    get: (id: string) => sessions.get(id),
    close: (id: string) => {
      const session = sessions.get(id)
      if (!session) return false
      ;(session as { status: string }).status = 'closed'
      return true
    },
    create: () => {
      const id = randomUUID()
      const listeners: Parameters<AgentSession['onEvent']>[0][] = []
      const session = {
        id,
        kind: 'wiki',
        status: 'ready',
        trustedLaunchKind: undefined,
        prompt: (_blocks: unknown, display: { text: string }) => {
          prompts.push(display.text)
        },
        onEvent: (listener: Parameters<AgentSession['onEvent']>[0]) => {
          listeners.push(listener)
          return () => listeners.splice(listeners.indexOf(listener), 1)
        }
      } as unknown as AgentSession
      sessions.set(id, session)
      return session
    }
  } as unknown as AgentSessionRegistry
  return { registry, sessions, prompts }
}

test('a manual ingest goes through a librarian session to a published package', async t => {
  const project = await mkdtemp(join(tmpdir(), 'wiki-operations-'))
  const db = createTestDatabase()
  const wiki = new WikiService({
    db,
    root: join(project, 'wiki'),
    eventBus: createEventBus()
  })
  const notes = new NotesService(
    project,
    join(project, 'notes'),
    true,
    createEventBus(),
    db
  )
  const { registry, prompts } = stubRegistry()
  const templates = new AgentTemplateService(db, () => registry.listPresets())
  const service = new WikiOperationsService({
    db,
    wiki,
    notes,
    registry,
    templates,
    eventBus: createEventBus()
  })
  t.after(async () => {
    service.close()
    await notes.identity.close()
    await wiki.close()
    await rm(project, { recursive: true, force: true })
  })
  const target = await wiki.create(
    { requestId: 'w', name: 'Wiki', language: 'en' },
    'user'
  )
  const note = await notes.save(
    'Notes/First.md',
    '---\ntitle: First\n---\n\n# First\n\nThe source.'
  )
  const started = await service.start(
    {
      requestId: 'op',
      kind: 'ingest',
      note: { storageId: note.storageId!, noteId: note.id! },
      wikiIds: [target.id],
      launch: { presetId: 'test' }
    },
    undefined
  )
  const operation = await service.get(started.id)
  assert.equal(operation.state, 'running')
  const sessionId = operation.sessionId
  assert.ok(sessionId)
  assert.match(prompts[0] ?? '', /Ingest the staged note/)

  let offset = 0
  for (;;) {
    const chunk = await service.readSource(
      { operationId: operation.id, offset },
      sessionId
    )
    offset = chunk.nextOffset
    if (offset >= chunk.total) break
  }
  const sourceFile = new WikiIngestRepository(db).operation(
    operation.id
  )?.sourceFile
  assert.ok(sourceFile)
  await service.putPage(
    {
      operationId: operation.id,
      wikiId: target.id,
      slug: 'first-note',
      title: 'First note',
      type: 'source',
      tags: ['note'],
      sources: [`raw/${sourceFile}`],
      body: '# First note\n\nSource text.'
    },
    sessionId
  )
  await service.putPage(
    {
      operationId: operation.id,
      wikiId: target.id,
      slug: 'the-source',
      title: 'The source',
      type: 'concept',
      tags: [],
      sources: ['first-note'],
      body: '# The source\n\nSee [[first-note]].'
    },
    sessionId
  )
  const committed = (await service.commit(
    {
      operationId: operation.id,
      wikiId: target.id
    },
    sessionId
  )) as { pagesCreated: string[] }
  assert.deepEqual(committed.pagesCreated, ['first-note', 'the-source'])
  const page = await wiki.page(target.id, 'the-source')
  assert.equal(page.valid, true)
  assert.deepEqual(
    page.sources.map(source => source.ref),
    ['first-note']
  )
})

test('a query answers only from pages read by its own operation', async t => {
  const project = await mkdtemp(join(tmpdir(), 'wiki-query-'))
  const db = createTestDatabase()
  const wiki = new WikiService({
    db,
    root: join(project, 'wiki'),
    eventBus: createEventBus()
  })
  const notes = new NotesService(
    project,
    join(project, 'notes'),
    true,
    createEventBus(),
    db
  )
  const { registry, prompts } = stubRegistry()
  const templates = new AgentTemplateService(db, () => registry.listPresets())
  templates.create({
    name: 'Librarian',
    presetId: 'test',
    modelId: 'model',
    level: null,
    roles: [DEFAULT_LIBRARIAN_ROLE]
  })
  const service = new WikiOperationsService({
    db,
    wiki,
    notes,
    registry,
    templates,
    eventBus: createEventBus()
  })
  t.after(async () => {
    service.close()
    await notes.identity.close()
    await wiki.close()
    await rm(project, { recursive: true, force: true })
  })
  const first = await wiki.create(
    { requestId: 'w1', name: 'First', language: 'en' },
    'user'
  )
  const second = await wiki.create(
    { requestId: 'w2', name: 'Second', language: 'ru' },
    'user'
  )
  const query = await service.startQuery(
    {
      requestId: 'q1',
      question: 'What is shared?',
      wikiIds: [first.id, second.id]
    },
    { sessionId: 'chat' }
  )
  assert.equal(query.kind, 'query')
  assert.match(prompts[0] ?? '', /Answer a question from the wiki/)
  assert.ok(query.sessionId)

  const read = (await service.readPage(
    { wikiId: first.id, slug: 'index' },
    query.sessionId
  )) as { hash: string }
  await assert.rejects(
    service.submitAnswer(
      {
        operationId: query.id,
        body: `See [[index]] and [[missing]].`,
        citations: [{ wikiId: first.id, slug: 'index', hash: read.hash }]
      },
      query.sessionId
    ),
    /no verified citation|exactly one citation/
  )

  const answer = await service.submitAnswer(
    {
      operationId: query.id,
      body: `See [[index]] for details.`,
      citations: [{ wikiId: first.id, slug: 'index', hash: read.hash }]
    },
    query.sessionId
  )
  assert.ok(answer && typeof answer === 'object')
  const completed = await service.get(query.id)
  assert.equal(completed.state, 'completed')
  assert.equal(completed.answer?.text, 'See [[index]] for details.')
  assert.equal(completed.answer?.citations.length, 1)
  assert.equal(completed.answerExpired, false)

  const saved = await service.saveAnswer(
    completed.id,
    { requestId: 'save-1', wikiIds: [second.id] },
    { deviceId: 'device' }
  )
  assert.equal(saved.kind, 'save_answer')
  assert.equal(saved.wikiIds.length, 1)
  const stored = new WikiIngestRepository(db).operation(saved.id)
  assert.equal(stored?.sourceKind, 'query-answer')
  assert.equal(stored?.sourceOriginId, completed.id)
  assert.match(stored?.sourceText ?? '', /githuman_query_answer:/)
  assert.match(prompts.at(-1) ?? '', /Save a saved wiki answer/)
})

async function queryHarness(
  t: import('node:test').TestContext,
  bus?: BusService
) {
  const project = await mkdtemp(join(tmpdir(), 'wiki-query-'))
  const db = createTestDatabase()
  const wiki = new WikiService({
    db,
    root: join(project, 'wiki'),
    eventBus: createEventBus()
  })
  const notes = new NotesService(
    project,
    join(project, 'notes'),
    true,
    createEventBus(),
    db
  )
  const stub = stubRegistry()
  const templates = new AgentTemplateService(db, () =>
    stub.registry.listPresets()
  )
  templates.create({
    name: 'Librarian',
    presetId: 'test',
    modelId: 'model',
    level: null,
    roles: [DEFAULT_LIBRARIAN_ROLE]
  })
  // A fixed time makes TTL and retry-budget edges exact.
  const clock: { fixed: Date | null } = { fixed: null }
  const services: WikiOperationsService[] = []
  const create = (nextBus?: BusService) => {
    const service = new WikiOperationsService({
      db,
      wiki,
      notes,
      registry: stub.registry,
      templates,
      eventBus: createEventBus(),
      now: () => clock.fixed ?? new Date(),
      ...(nextBus ? { bus: nextBus } : {})
    })
    services.push(service)
    return service
  }
  const service = create(bus)
  t.after(async () => {
    for (const item of services) item.close()
    await notes.identity.close()
    await wiki.close()
    await rm(project, { recursive: true, force: true })
  })
  const target = await wiki.create(
    { requestId: 'w1', name: 'First', language: 'en' },
    'user'
  )
  return { db, wiki, service, create, target, clock, ...stub }
}

test('a device query keeps no bus outbox', async t => {
  const { db, service, target } = await queryHarness(t)
  const query = await service.startQuery(
    { requestId: 'q-device', question: 'What is here?' },
    { deviceId: 'device' }
  )
  assert.ok(query.sessionId)
  const read = (await service.readPage(
    { wikiId: target.id, slug: 'index' },
    query.sessionId
  )) as { hash: string }
  await service.submitAnswer(
    {
      operationId: query.id,
      body: 'Nothing yet.',
      citations: [{ wikiId: target.id, slug: 'index', hash: read.hash }]
    },
    query.sessionId
  )
  assert.equal((await service.get(query.id)).state, 'completed')
  assert.equal(new WikiQueryRepository(db).outbox(query.id), undefined)
})

test('a link to a page cited at two versions is not ambiguous', async t => {
  const { db, service, target } = await queryHarness(t)
  const query = await service.startQuery(
    { requestId: 'q-versions', question: 'What is here?' },
    { deviceId: 'device' }
  )
  assert.ok(query.sessionId)
  const read = (await service.readPage(
    { wikiId: target.id, slug: 'index' },
    query.sessionId
  )) as { hash: string; revision: number }
  new WikiQueryRepository(db).recordRead({
    operationId: query.id,
    wikiId: target.id,
    slug: 'index',
    hash: 'newer-hash',
    revision: read.revision + 1,
    readAt: new Date().toISOString()
  })
  await service.submitAnswer(
    {
      operationId: query.id,
      body: 'See [[index]].',
      citations: [
        { wikiId: target.id, slug: 'index', hash: read.hash },
        { wikiId: target.id, slug: 'index', hash: 'newer-hash' }
      ]
    },
    query.sessionId
  )
  assert.equal((await service.get(query.id)).state, 'completed')
})

test('a blank answer is rejected', async t => {
  const { service } = await queryHarness(t)
  const query = await service.startQuery(
    { requestId: 'q-blank', question: 'What is here?' },
    { deviceId: 'device' }
  )
  assert.ok(query.sessionId)
  await assert.rejects(
    service.submitAnswer(
      { operationId: query.id, body: ' \n\t ', citations: [] },
      query.sessionId
    ),
    /answer/i
  )
  assert.equal((await service.get(query.id)).state, 'running')
})

test('recovery re-arms a retry that is not due yet', async t => {
  let fail = true
  const sent: string[] = []
  const bus = {
    send: (_sender: string, input: { requestId: string }) => {
      if (fail) throw new Error('bus busy')
      sent.push(input.requestId)
      return { message: { id: 'm' }, replayed: false }
    }
  } as unknown as BusService
  const { db, service, create, target, registry } = await queryHarness(t, bus)
  const chat = registry.create({} as never, {} as never)
  const query = await service.startQuery(
    { requestId: 'q-retry', question: 'What is here?' },
    { sessionId: chat.id }
  )
  assert.ok(query.sessionId)
  const read = (await service.readPage(
    { wikiId: target.id, slug: 'index' },
    query.sessionId
  )) as { hash: string }
  await service.submitAnswer(
    {
      operationId: query.id,
      body: 'Nothing yet.',
      citations: [{ wikiId: target.id, slug: 'index', hash: read.hash }]
    },
    query.sessionId
  )
  const queries = new WikiQueryRepository(db)
  assert.equal(queries.outbox(query.id)?.state, 'pending')
  // Simulate a restart: the old timers are gone and the retry is 100 ms away.
  service.close()
  fail = false
  const now = new Date()
  queries.retryOutbox(
    query.id,
    'bus busy',
    new Date(now.getTime() + 100).toISOString(),
    now.toISOString()
  )
  create(bus).recoverOutbox()
  assert.equal(queries.outbox(query.id)?.state, 'pending')
  await sleep(300)
  assert.equal(queries.outbox(query.id)?.state, 'delivered')
  assert.deepEqual(sent, [`wiki-query:${query.id}`])
})

function fakeBus() {
  const messages = new Map<string, string>()
  const state = { fail: false, sends: 0 }
  const bus = {
    send: (_sender: string, input: { requestId: string; body: string }) => {
      if (state.fail) throw new Error('bus busy')
      if (messages.has(input.requestId)) {
        return { message: { id: 'm' }, replayed: true }
      }
      state.sends++
      messages.set(input.requestId, input.body)
      return { message: { id: 'm' }, replayed: false }
    }
  } as unknown as BusService
  return { bus, messages, state }
}

async function runningQuery(
  harness: Awaited<ReturnType<typeof queryHarness>>,
  requestId: string,
  requester: { sessionId?: string; deviceId?: string } = { deviceId: 'device' }
) {
  const query = await harness.service.startQuery(
    { requestId, question: 'What is here?' },
    requester
  )
  assert.ok(query.sessionId)
  return { id: query.id, sessionId: query.sessionId }
}

test('a repeated submit returns the first answer unchanged', async t => {
  const harness = await queryHarness(t)
  const query = await runningQuery(harness, 'q-repeat')
  const first = await harness.service.submitAnswer(
    { operationId: query.id, body: 'First.', citations: [] },
    query.sessionId
  )
  const again = await harness.service.submitAnswer(
    { operationId: query.id, body: 'First.', citations: [] },
    query.sessionId
  )
  assert.deepEqual(again, first)
  await assert.rejects(
    harness.service.submitAnswer(
      { operationId: query.id, body: 'Other.', citations: [] },
      query.sessionId
    ),
    /no longer active/
  )
  assert.equal((await harness.service.get(query.id)).answer?.text, 'First.')
})

test('the answer text is deleted when the save window ends', async t => {
  const harness = await queryHarness(t)
  const { service, db, clock } = harness
  const query = await runningQuery(harness, 'q-ttl')
  const start = Date.now()
  clock.fixed = new Date(start)
  await service.submitAnswer(
    { operationId: query.id, body: 'Answer.', citations: [] },
    query.sessionId
  )
  clock.fixed = new Date(start + WIKI_ANSWER_TTL_MS - 1)
  assert.equal((await service.get(query.id)).answer?.text, 'Answer.')
  clock.fixed = new Date(start + WIKI_ANSWER_TTL_MS)
  const expired = await service.get(query.id)
  assert.equal(expired.answer, null)
  assert.equal(expired.answerExpired, true)
  await assert.rejects(
    service.saveAnswer(
      query.id,
      { requestId: 'save-late', wikiIds: [harness.target.id] },
      { deviceId: 'device' }
    ),
    /expired/i
  )
  service.purgeExpiredAnswers()
  const row = new WikiIngestRepository(db).operation(query.id)
  assert.equal(row?.answerText, null)
  assert.equal(row?.citations, null)
  assert.equal((await service.get(query.id)).answerExpired, true)
})

test('an answer at the size limit passes and one byte more fails', async t => {
  const harness = await queryHarness(t)
  const exact = await runningQuery(harness, 'q-exact')
  await harness.service.submitAnswer(
    {
      operationId: exact.id,
      body: 'a'.repeat(WIKI_ANSWER_MAX_BYTES),
      citations: []
    },
    exact.sessionId
  )
  assert.equal((await harness.service.get(exact.id)).state, 'completed')
  const over = await runningQuery(harness, 'q-over')
  await assert.rejects(
    harness.service.submitAnswer(
      {
        operationId: over.id,
        body: 'a'.repeat(WIKI_ANSWER_MAX_BYTES + 1),
        citations: []
      },
      over.sessionId
    ),
    /240 KiB/
  )
  assert.equal((await harness.service.get(over.id)).state, 'running')
})

test('a chat answer that exceeds the bus envelope is rejected before completion', async t => {
  const { bus } = fakeBus()
  const harness = await queryHarness(t, bus)
  const chat = harness.registry.create({} as never, {} as never)
  // Each newline takes two bytes in the JSON envelope: 200 KiB of text is 300 KiB on the bus.
  const body = 'x\n'.repeat(100 * 1024)
  const chatQuery = await runningQuery(harness, 'q-big-chat', {
    sessionId: chat.id
  })
  await assert.rejects(
    harness.service.submitAnswer(
      { operationId: chatQuery.id, body, citations: [] },
      chatQuery.sessionId
    ),
    /bus message limit/
  )
  assert.equal((await harness.service.get(chatQuery.id)).state, 'running')
  const deviceQuery = await runningQuery(harness, 'q-big-device')
  await harness.service.submitAnswer(
    {
      operationId: deviceQuery.id,
      body: 'x\n'.repeat(100 * 1024),
      citations: []
    },
    deviceQuery.sessionId
  )
  assert.equal((await harness.service.get(deviceQuery.id)).state, 'completed')
})

test('a closed requester gets no message and keeps no payload', async t => {
  const { bus, state } = fakeBus()
  const harness = await queryHarness(t, bus)
  const chat = harness.registry.create({} as never, {} as never)
  const query = await runningQuery(harness, 'q-closed', {
    sessionId: chat.id
  })
  harness.registry.close(chat.id)
  await harness.service.submitAnswer(
    { operationId: query.id, body: 'Answer.', citations: [] },
    query.sessionId
  )
  const outbox = new WikiQueryRepository(harness.db).outbox(query.id)
  assert.equal(outbox?.state, 'unavailable')
  assert.equal(outbox?.body, null)
  assert.equal(state.sends, 0)
  assert.equal((await harness.service.get(query.id)).answer?.text, 'Answer.')
})

test('bus failures stop at the retry budget and drop the payload', async t => {
  const { bus, state } = fakeBus()
  state.fail = true
  const harness = await queryHarness(t, bus)
  const chat = harness.registry.create({} as never, {} as never)
  const query = await runningQuery(harness, 'q-budget', {
    sessionId: chat.id
  })
  const start = Date.now()
  harness.clock.fixed = new Date(start)
  await harness.service.submitAnswer(
    { operationId: query.id, body: 'Answer.', citations: [] },
    query.sessionId
  )
  const queries = new WikiQueryRepository(harness.db)
  assert.equal(queries.outbox(query.id)?.state, 'pending')
  harness.clock.fixed = new Date(start + WIKI_QUERY_OUTBOX_RETRY_MS)
  harness.service.recoverOutbox()
  const outbox = queries.outbox(query.id)
  assert.equal(outbox?.state, 'unavailable')
  assert.equal(outbox?.body, null)
  assert.match(outbox?.error ?? '', /bus busy/)
})

test('a crash after the bus send does not duplicate the message', async t => {
  const { bus, state, messages } = fakeBus()
  state.fail = true
  const harness = await queryHarness(t, bus)
  const chat = harness.registry.create({} as never, {} as never)
  const query = await runningQuery(harness, 'q-crash', {
    sessionId: chat.id
  })
  await harness.service.submitAnswer(
    { operationId: query.id, body: 'Answer.', citations: [] },
    query.sessionId
  )
  const queries = new WikiQueryRepository(harness.db)
  const body = queries.outbox(query.id)?.body
  assert.ok(body)
  // The bus stored the message, then the server stopped before it marked the outbox.
  harness.service.close()
  state.fail = false
  messages.set(`wiki-query:${query.id}`, body)
  harness.clock.fixed = new Date(Date.now() + 5000)
  harness.create(bus).recoverOutbox()
  assert.equal(queries.outbox(query.id)?.state, 'delivered')
  assert.equal(queries.outbox(query.id)?.body, null)
  assert.equal(messages.size, 1)
  assert.equal(state.sends, 0)
})

test('a restart interrupts a running query and tells the requester once', async t => {
  const { bus, messages } = fakeBus()
  const harness = await queryHarness(t, bus)
  const chat = harness.registry.create({} as never, {} as never)
  const query = await runningQuery(harness, 'q-restart', {
    sessionId: chat.id
  })
  harness.service.close()
  const restarted = harness.create(bus)
  restarted.recoverOutbox()
  restarted.recoverOutbox()
  const operation = await restarted.get(query.id)
  assert.equal(operation.state, 'interrupted')
  assert.equal(messages.size, 1)
  assert.match([...messages.values()][0] ?? '', /"state":"interrupted"/)
})

test('a cancelled query reports once and accepts no later answer', async t => {
  const { bus, messages } = fakeBus()
  const harness = await queryHarness(t, bus)
  const chat = harness.registry.create({} as never, {} as never)
  const query = await runningQuery(harness, 'q-cancel', {
    sessionId: chat.id
  })
  const cancelled = await harness.service.cancel(query.id)
  assert.equal(cancelled.state, 'cancelled')
  await assert.rejects(
    harness.service.submitAnswer(
      { operationId: query.id, body: 'Late.', citations: [] },
      query.sessionId
    ),
    /no longer active/
  )
  await harness.service.cancel(query.id)
  assert.equal(messages.size, 1)
  assert.match([...messages.values()][0] ?? '', /"state":"cancelled"/)
  assert.equal((await harness.service.get(query.id)).answer, null)
})
