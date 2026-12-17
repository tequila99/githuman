import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, symlink } from 'node:fs/promises'
import { applyWikiMigrations } from '../../../src/server/db/wiki-migrations.ts'
import { canonicalJson } from '../../../src/shared/utils/canonical-json.ts'
import { sha256Hex } from '../../../src/server/utils/hash.ts'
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
import type { WikiFilesRepository } from '../../../src/server/repositories/wiki-files.repo.ts'
import { WikiQueryRepository } from '../../../src/server/repositories/wiki-query.repo.ts'
import type { BusService } from '../../../src/server/services/bus.service.ts'
import type { AgentSessionRegistry } from '../../../src/server/services/agent/session-registry.ts'
import type { AgentSession } from '../../../src/server/services/agent/agent-session.ts'
import type { AgentChatEvent } from '../../../src/shared/agents/types.ts'
import { DEFAULT_LIBRARIAN_ROLE } from '../../../src/shared/agent-templates/constants.ts'
import {
  WIKI_ANSWER_MAX_BYTES,
  WIKI_ANSWER_TTL_MS,
  WIKI_FOLDER_INGEST_MAX,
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
  const listeners = new Map<
    string,
    Set<Parameters<AgentSession['onEvent']>[0]>
  >()
  let eventId = 0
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
      const own = new Set<Parameters<AgentSession['onEvent']>[0]>()
      listeners.set(id, own)
      const session = {
        id,
        kind: 'wiki',
        status: 'ready',
        trustedLaunchKind: undefined,
        presetId: 'test',
        modelLaunch: () => null,
        prompt: (_blocks: unknown, display: { text: string }) => {
          prompts.push(display.text)
        },
        onEvent: (listener: Parameters<AgentSession['onEvent']>[0]) => {
          own.add(listener)
          return () => own.delete(listener)
        }
      } as unknown as AgentSession
      sessions.set(id, session)
      return session
    }
  } as unknown as AgentSessionRegistry
  const emit = (id: string, event: AgentChatEvent) => {
    for (const listener of listeners.get(id) ?? []) {
      listener({ id: ++eventId, at: Date.now(), event })
    }
  }
  return { registry, sessions, prompts, emit }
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
  const eventBus = createEventBus()
  const events: { state?: string; kind?: string }[] = []
  eventBus.subscribe(event => {
    if (event.type === 'wiki:operation') events.push(event)
  })
  const service = new WikiOperationsService({
    db,
    wiki,
    notes,
    registry,
    templates,
    eventBus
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
  const files = (wiki as unknown as { files: WikiFilesRepository }).files
  const writeAtomic = files.writeAtomic.bind(files)
  let cancelledDuringCommit = false
  t.mock.method(
    files,
    'writeAtomic',
    async (...args: Parameters<WikiFilesRepository['writeAtomic']>) => {
      if (!cancelledDuringCommit) {
        cancelledDuringCommit = true
        const during = await service.cancel(operation.id)
        assert.equal(during.state, 'running')
        assert.notEqual(registry.get(sessionId)?.status, 'closed')
      }
      return writeAtomic(...args)
    }
  )
  const committed = (await service.commit(
    {
      operationId: operation.id,
      wikiId: target.id
    },
    sessionId
  )) as { pagesCreated: string[] }
  assert.equal(cancelledDuringCommit, true)
  assert.equal((await service.get(operation.id)).state, 'completed')
  assert.deepEqual(
    events.map(event => event.state),
    ['queued', 'running', 'completed']
  )
  assert.ok(events.every(event => event.kind === 'ingest'))
  assert.deepEqual(committed.pagesCreated, ['first-note', 'the-source'])
  const page = await wiki.page(target.id, 'the-source')
  assert.equal(page.valid, true)
  assert.deepEqual(
    page.sources.map(source => source.ref),
    ['first-note']
  )
})

test('a normal end before commit gets one continuation', async t => {
  const project = await mkdtemp(join(tmpdir(), 'wiki-continue-'))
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
  const { registry, prompts, emit } = stubRegistry()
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
  const note = await notes.save('Notes/First.md', '# First')
  const started = await service.start({
    requestId: 'op',
    kind: 'ingest',
    note: { storageId: note.storageId!, noteId: note.id! },
    wikiIds: [target.id],
    launch: { presetId: 'test' }
  })
  const operation = await service.get(started.id)
  const sessionId = operation.sessionId
  assert.ok(sessionId)
  assert.equal(prompts.length, 1)

  emit(sessionId, { type: 'stop', stopReason: 'end_turn' })
  emit(sessionId, { type: 'status', status: 'ready' })
  assert.equal(prompts.length, 2)
  assert.match(prompts[1] ?? '', /wiki\.commit/)
  assert.equal((await service.get(operation.id)).state, 'running')

  emit(sessionId, { type: 'stop', stopReason: 'end_turn' })
  emit(sessionId, { type: 'status', status: 'ready' })
  assert.equal((await service.get(operation.id)).state, 'failed')
  assert.equal(prompts.length, 2)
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
  assert.match(prompts[0] ?? '', /Answer a question with the wiki/)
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
  return { db, wiki, notes, templates, service, create, target, clock, ...stub }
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

test('the view names the requester chat and hides the device', async t => {
  const harness = await queryHarness(t)
  const chat = harness.registry.create({} as never, {} as never)
  const fromChat = await runningQuery(harness, 'q-chat', {
    sessionId: chat.id,
    deviceId: 'device'
  })
  const fromUi = await runningQuery(harness, 'q-ui')
  const view = await harness.service.get(fromChat.id)
  assert.equal(view.requesterSessionId, chat.id)
  assert.equal(JSON.stringify(view).includes('device'), false)
  assert.equal((await harness.service.get(fromUi.id)).requesterSessionId, null)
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

test('restart interrupts every active ingest state and cancels unfinished targets', async t => {
  const project = await mkdtemp(join(tmpdir(), 'wiki-restart-'))
  const db = createTestDatabase()
  const eventBus = createEventBus()
  const events: { state?: string; kind?: string }[] = []
  eventBus.subscribe(event => {
    if (event.type === 'wiki:operation') events.push(event)
  })
  const wiki = new WikiService({ db, root: join(project, 'wiki'), eventBus })
  const notes = new NotesService(
    project,
    join(project, 'notes'),
    true,
    eventBus,
    db
  )
  const { registry } = stubRegistry()
  const templates = new AgentTemplateService(db, () => registry.listPresets())
  const service = new WikiOperationsService({
    db,
    wiki,
    notes,
    registry,
    templates,
    eventBus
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
  const note = await notes.save('Note.md', '# Note')
  const repo = new WikiIngestRepository(db)
  const ids: string[] = []
  for (const state of [
    'awaiting_choice',
    'awaiting_targets',
    'queued',
    'running'
  ] as const) {
    const op = await service.start({
      requestId: state,
      kind: 'ingest',
      note: { storageId: note.storageId!, noteId: note.id! },
      wikiIds: [target.id]
    })
    repo.updateOperation(op.id, { state })
    ids.push(op.id)
  }
  const secondWiki = await wiki.create(
    { requestId: 'w2', name: 'Second', language: 'en' },
    'user'
  )
  const mixed = await service.start({
    requestId: 'mixed',
    kind: 'ingest',
    note: { storageId: note.storageId!, noteId: note.id! },
    wikiIds: [target.id, secondWiki.id]
  })
  repo.updateOperation(mixed.id, { state: 'running' })
  const committed = repo.target(mixed.id, target.id)!
  repo.putTarget({ ...committed, state: 'committed', phase: 'committed' })
  events.length = 0
  await service.recoverIngest()
  for (const id of ids) {
    const op = await service.get(id)
    assert.equal(op.state, 'interrupted')
    assert.ok(op.finishedAt)
    assert.match(op.error!, /restarted/)
    assert.ok(op.targets.every(item => item.state === 'cancelled'))
  }
  assert.equal((await service.get(mixed.id)).state, 'interrupted')
  assert.equal(repo.target(mixed.id, target.id)?.state, 'committed')
  assert.equal(repo.target(mixed.id, secondWiki.id)?.state, 'cancelled')
  assert.equal(events.length, 5)
  assert.ok(
    events.every(
      event => event.state === 'interrupted' && event.kind === 'ingest'
    )
  )
})

test('ingest publishes state and kind for choice, targets and cancellation', async t => {
  const project = await mkdtemp(join(tmpdir(), 'wiki-transitions-'))
  const db = createTestDatabase()
  const eventBus = createEventBus()
  const events: { state?: string; kind?: string }[] = []
  eventBus.subscribe(event => {
    if (event.type === 'wiki:operation') events.push(event)
  })
  const wiki = new WikiService({ db, root: join(project, 'wiki'), eventBus })
  const notes = new NotesService(
    project,
    join(project, 'notes'),
    true,
    eventBus,
    db
  )
  const { registry } = stubRegistry()
  const templates = new AgentTemplateService(db, () => registry.listPresets())
  const service = new WikiOperationsService({
    db,
    wiki,
    notes,
    registry,
    templates,
    eventBus
  })
  t.after(async () => {
    service.close()
    await notes.identity.close()
    await wiki.close()
    await rm(project, { recursive: true, force: true })
  })
  const wikiTarget = await wiki.create(
    { requestId: 'w', name: 'Wiki', language: 'en' },
    'user'
  )
  const note = await notes.save('Note.md', '# Note')
  const op = await service.start({
    requestId: 'auto',
    kind: 'ingest',
    note: { storageId: note.storageId!, noteId: note.id! },
    auto: true
  })
  assert.equal(op.state, 'awaiting_choice')
  const beforeChoice = events.length
  const chosen = await service.choose(op.id, { presetId: 'test' })
  assert.equal(chosen.state, 'running')
  assert.equal(events[beforeChoice]?.state, 'queued')
  assert.equal(events[beforeChoice + 1]?.state, 'running')
  await service.proposeTargets(
    { operationId: op.id, wikiIds: [wikiTarget.id], reason: 'Reason' },
    chosen.sessionId!
  )
  const before = events.length
  await service.confirmTargets(op.id, { wikiIds: [wikiTarget.id] })
  assert.equal(events[before]?.state, 'queued')
  assert.equal(events[before + 1]?.state, 'running')
  await service.cancel(op.id)
  assert.equal(events.at(-1)?.state, 'cancelled')
  assert.deepEqual(
    new Set(events.map(event => event.state)),
    new Set([
      'queued',
      'awaiting_choice',
      'running',
      'awaiting_targets',
      'cancelled'
    ])
  )
  t.mock.method(registry, 'create', () => {
    throw new Error('Agent unavailable')
  })
  const failed = await service.start({
    requestId: 'failed',
    kind: 'ingest',
    note: { storageId: note.storageId!, noteId: note.id! },
    auto: true,
    launch: { presetId: 'test' }
  })
  assert.equal(failed.state, 'failed')
  assert.equal(events.at(-1)?.state, 'failed')
  assert.ok(events.every(event => event.kind === 'ingest'))
})

test('folder scan counts only present descendants with a source in this wiki and storage', async t => {
  const { db, notes, service, target } = await queryHarness(t)
  const published = await notes.save('a/First.md', '# First')
  const nested = await notes.save('a/sub/Nested.md', '# Nested')
  await notes.save('ab/Outside.md', '# Outside')
  await notes.folder('empty')
  const removed = await notes.save('a/Removed.md', '# Removed')
  await notes.delete(removed.id!, removed.storageId!)
  const missing = await notes.save('a/Missing.md', '# Missing')
  const storageId = published.storageId!
  const source = {
    id: randomUUID(),
    wikiId: target.id,
    file: 'old.md',
    kind: 'note' as const,
    noteStorageId: storageId,
    noteId: published.id!,
    notePath: published.path,
    queryOperationId: null,
    answerHash: null,
    contentHash: 'old',
    images: [],
    createdAt: new Date().toISOString()
  }
  const repo = new WikiIngestRepository(db)
  repo.putSource(source)
  repo.putSource({
    ...source,
    id: randomUUID(),
    noteId: nested.id!,
    noteStorageId: randomUUID()
  })
  repo.putSource({
    ...source,
    id: randomUUID(),
    noteId: nested.id!,
    wikiId: randomUUID()
  })
  await notes.rename(published.path, 'Moved.md', false)
  await rm(join(notes.root, missing.path))
  const scan = (folder: string) =>
    service.scan({ wikiId: target.id, storageId, folder })
  assert.deepEqual(await scan('a'), {
    total: 2,
    ingested: 1,
    candidates: [{ noteId: nested.id, path: nested.path }],
    truncated: false
  })
  assert.equal((await scan('')).total, 3)
  assert.deepEqual(await scan('empty'), {
    total: 0,
    ingested: 0,
    candidates: [],
    truncated: false
  })
  await symlink(join(notes.root, 'a'), join(notes.root, 'link'))
  for (const folder of ['a/sub/Nested.md', 'absent', '../a', 'link']) {
    await assert.rejects(scan(folder))
  }
  await assert.rejects(
    service.scan({ folder: '', storageId: randomUUID(), wikiId: target.id })
  )
  await assert.rejects(
    service.scan({ folder: '', storageId, wikiId: randomUUID() })
  )
  assert.deepEqual(repo.operations(), [])
})

test('folder scan returns at most the scan limit and reports the rest', async t => {
  const { notes, service, target } = await queryHarness(t)
  let storageId = ''
  for (let i = 0; i <= WIKI_FOLDER_INGEST_MAX; i++) {
    const name = String(i).padStart(4, '0')
    storageId = (await notes.save(`big/${name}.md`, `# ${name}`)).storageId!
  }
  const scan = await service.scan({
    wikiId: target.id,
    storageId,
    folder: 'big'
  })
  assert.equal(scan.total, WIKI_FOLDER_INGEST_MAX + 1)
  assert.equal(scan.ingested, 0)
  assert.equal(scan.candidates.length, WIKI_FOLDER_INGEST_MAX)
  assert.equal(scan.candidates[0]?.path, 'big/0000.md')
  assert.equal(scan.truncated, true)
})

test('the next operation of a wiki opens its session only after the previous session closes', async t => {
  const { db, service, notes, target, sessions, emit } = await queryHarness(t)
  const first = await notes.save('First.md', '# First')
  const second = await notes.save('Second.md', '# Second')
  const start = (note: typeof first, requestId: string) =>
    service.start({
      requestId,
      kind: 'ingest',
      deduplication: 'note',
      launch: { presetId: 'test' },
      note: { noteId: note.id!, storageId: note.storageId! },
      wikiIds: [target.id]
    })
  const one = await start(first, 'one')
  const two = await start(second, 'two')
  assert.equal(two.state, 'queued')
  await service.readSource({ operationId: one.id, offset: 0 }, one.sessionId!)
  const file = new WikiIngestRepository(db).operation(one.id)!.sourceFile
  await service.putPage(
    {
      operationId: one.id,
      wikiId: target.id,
      slug: 'first',
      type: 'source',
      tags: [],
      title: 'First',
      sources: [`raw/${file}`],
      body: 'First note.'
    },
    one.sessionId!
  )
  const session = sessions.get(one.sessionId!) as { status: string }
  // The librarian still writes its report after the commit.
  session.status = 'busy'
  await service.commit(
    { operationId: one.id, wikiId: target.id },
    one.sessionId!
  )
  await sleep(20)
  assert.equal((await service.get(two.id)).state, 'queued')
  assert.equal(sessions.size, 1)
  session.status = 'ready'
  emit(one.sessionId!, { type: 'stop', stopReason: 'end_turn' })
  await sleep(20)
  assert.equal(session.status, 'closed')
  const running = await service.get(two.id)
  assert.equal(running.state, 'running')
  assert.ok(running.sessionId && running.sessionId !== one.sessionId)
  const open = [...sessions.values()].filter(item => item.status !== 'closed')
  assert.equal(open.length, 1)
})

test('queued folder ingests recheck note identity before opening a session', async t => {
  const { db, service, notes, wiki, target, sessions } = await queryHarness(t)
  const note = await notes.save('First.md', '# First')
  const input = {
    kind: 'ingest' as const,
    deduplication: 'note' as const,
    launch: { presetId: 'test' },
    note: { noteId: note.id!, storageId: note.storageId! },
    wikiIds: [target.id]
  }
  const first = await service.start({ ...input, requestId: 'first' })
  await notes.save(note.path, '# Changed', note.version)
  const second = await service.start({ ...input, requestId: 'second' })
  assert.equal(second.state, 'queued')
  const scan = { wikiId: target.id, folder: '', storageId: note.storageId! }
  assert.equal((await service.scan(scan)).candidates.length, 1)
  await service.readSource(
    { operationId: first.id, offset: 0 },
    first.sessionId!
  )
  const file = new WikiIngestRepository(db).operation(first.id)!.sourceFile
  await service.putPage(
    {
      operationId: first.id,
      wikiId: target.id,
      slug: 'first',
      type: 'source',
      tags: [],
      title: 'First',
      sources: [`raw/${file}`],
      body: 'First note.'
    },
    first.sessionId!
  )
  await service.commit(
    { operationId: first.id, wikiId: target.id },
    first.sessionId!
  )
  await wiki.scheduleOperation(target.id, async () => {})
  const skipped = await service.get(second.id)
  assert.equal(skipped.state, 'completed')
  assert.equal(skipped.targets[0]?.state, 'skipped')
  assert.equal(skipped.targets[0]?.receipt?.sourceFile, file)
  assert.equal(skipped.sessionId, null)
  assert.equal((await service.scan(scan)).ingested, 1)
  assert.equal(
    (await service.start({ ...input, requestId: 'after' })).targets[0]?.state,
    'skipped'
  )
  assert.equal(sessions.size, 1)
  const changed = await service.start({
    ...input,
    requestId: 'changed',
    deduplication: 'content'
  })
  assert.equal(changed.state, 'running')
})

test('folder admission coalesces retries, rejects stale choices and rolls back incomplete targets', async t => {
  const { service, notes, target, db, sessions, templates } =
    await queryHarness(t)
  const note = await notes.save('Note.md', '# Note')
  const input = {
    requestId: 'stable',
    kind: 'ingest' as const,
    deduplication: 'note' as const,
    launch: { presetId: 'test' },
    note: { noteId: note.id!, storageId: note.storageId! },
    wikiIds: [target.id]
  }
  const repo = new WikiIngestRepository(db)
  await assert.rejects(
    service.start({ ...input, launch: { presetId: 'unavailable' } })
  )
  await assert.rejects(
    service.start({
      ...input,
      launch: { templateId: templates.list()[0].id, templateRevision: 100 }
    })
  )
  db.exec(
    "CREATE TRIGGER reject_target BEFORE INSERT ON wiki_operation_targets BEGIN SELECT RAISE(ABORT, 'target failure'); END"
  )
  await assert.rejects(service.start(input), /target failure/)
  assert.deepEqual(repo.operations(), [])
  db.exec('DROP TRIGGER reject_target')
  let markReading!: () => void
  let release!: () => void
  const reading = new Promise<void>(resolve => {
    markReading = resolve
  })
  const released = new Promise<void>(resolve => {
    release = resolve
  })
  const read = notes.identity.readId.bind(notes.identity)
  const spy = t.mock.method(
    notes.identity,
    'readId',
    async (...args: Parameters<typeof read>) => {
      markReading()
      await released
      return read(...args)
    }
  )
  const first = service.start(input)
  await reading
  const retry = service.start(input)
  await assert.rejects(
    service.start({ ...input, deduplication: 'content' }),
    /other parameters/
  )
  release()
  const operation = await first
  assert.deepEqual(await retry, operation)
  assert.equal(sessions.size, 1)
  assert.equal(spy.mock.callCount(), 1)
  assert.equal(repo.operations().length, 1)
  await notes.delete(note.id!, note.storageId!)
  assert.equal((await service.start(input)).id, operation.id)
  await assert.rejects(service.start({ ...input, requestId: 'deleted' }))
})

test('pre-migration content digests replay with either spelling of the content policy', async t => {
  const { db, service, notes, target } = await queryHarness(t)
  const note = await notes.save('Legacy.md', '# Legacy')
  const input = {
    kind: 'ingest' as const,
    requestId: 'old',
    launch: { presetId: 'test' },
    note: { noteId: note.id!, storageId: note.storageId! },
    wikiIds: [target.id]
  }
  const op = await service.start(input)
  const digest = sha256Hex(
    canonicalJson({
      kind: 'ingest',
      note: input.note,
      wikiIds: input.wikiIds,
      auto: false,
      launch: input.launch
    })
  )
  db.exec('ALTER TABLE wiki_operations DROP COLUMN deduplication')
  db.prepare('UPDATE wiki_operations SET request_digest=? WHERE id=?').run(
    digest,
    op.id
  )
  applyWikiMigrations(db)
  await notes.delete(note.id!, note.storageId!)
  assert.equal((await service.start(input)).id, op.id)
  assert.equal(
    (await service.start({ ...input, deduplication: 'content' })).id,
    op.id
  )
  await assert.rejects(
    service.start({ ...input, deduplication: 'note' }),
    /other parameters/
  )
})

function chatWithModel(registry: AgentSessionRegistry) {
  const chat = registry.create('test', null)
  Object.assign(chat, {
    kind: undefined,
    modelLaunch: () => ({
      presetId: 'test',
      modelId: 'chat-model',
      level: 'high'
    })
  })
  return chat
}

test('a chat ingest saves composed Markdown as an inbox note and runs with the chat model', async t => {
  const { service, registry } = await queryHarness(t)
  const chat = chatWithModel(registry)
  const input = {
    requestId: 'chat-ingest',
    title: 'Факты: из чата?',
    markdown: 'Текст со скриншота.'
  }
  const started = await service.startFromChat(input, chat.id)
  assert.equal(started.kind, 'ingest')
  assert.equal(started.phase, 'routing')
  assert.match(
    started.note?.path ?? '',
    /^Wiki inbox\/\d{4}-\d{2}-\d{2} Факты из чата\.md$/
  )
  assert.deepEqual(started.launch, {
    presetId: 'test',
    modelId: 'chat-model',
    level: 'high'
  })
  assert.equal((await service.startFromChat(input, chat.id)).id, started.id)
  await assert.rejects(
    service.startFromChat({ ...input, markdown: 'Other.' }, chat.id),
    /other parameters/
  )
  // A second source with the same title gets its own note.
  const second = await service.startFromChat(
    { ...input, requestId: 'chat-ingest-2' },
    chat.id
  )
  assert.notEqual(second.note?.noteId, started.note?.noteId)
})

test('a chat ingest needs exactly one source', async t => {
  const { service, registry, target } = await queryHarness(t)
  const chat = chatWithModel(registry)
  await assert.rejects(
    service.startFromChat({ requestId: 'none', wikiIds: [target.id] }, chat.id),
    /either note or markdown/
  )
  await assert.rejects(
    service.startFromChat(
      {
        requestId: 'both',
        note: { storageId: randomUUID(), noteId: randomUUID() },
        title: 'T',
        markdown: 'M'
      },
      chat.id
    ),
    /either note or markdown/
  )
})

test('a chat query runs with the chat model', async t => {
  const { service, registry } = await queryHarness(t)
  const chat = chatWithModel(registry)
  const query = await service.startQuery(
    { requestId: 'chat-query', question: 'What is here?' },
    { sessionId: chat.id }
  )
  assert.equal(query.launch?.modelId, 'chat-model')
  assert.equal(query.launch?.templateId, undefined)
})

test('a chat lint reports its end to the chat', async t => {
  const { bus, messages } = fakeBus()
  const { service, registry, target } = await queryHarness(t, bus)
  const chat = chatWithModel(registry)
  const lint = await service.startLint(
    { requestId: 'chat-lint', wikiId: target.id },
    { sessionId: chat.id }
  )
  await service.cancel(lint.id)
  const body = JSON.parse(messages.get(`wiki-query:${lint.id}`) ?? '{}')
  assert.equal(body.type, 'wiki-operation-result')
  assert.equal(body.kind, 'lint')
  assert.equal(body.state, 'cancelled')
  assert.deepEqual(
    body.targets.map((item: { wikiId: string }) => item.wikiId),
    [target.id]
  )
})
