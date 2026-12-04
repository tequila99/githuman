import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import { createEventBus } from '../../../src/server/event-bus.ts'
import { WikiService } from '../../../src/server/services/wiki/wiki.service.ts'
import { WikiOperationsService } from '../../../src/server/services/wiki/wiki-operations.service.ts'
import { NotesService } from '../../../src/server/services/notes.service.ts'
import { AgentTemplateService } from '../../../src/server/services/agent-template.service.ts'
import { WikiIngestRepository } from '../../../src/server/repositories/wiki-ingest.repo.ts'
import type { AgentSessionRegistry } from '../../../src/server/services/agent/session-registry.ts'
import type { AgentSession } from '../../../src/server/services/agent/agent-session.ts'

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
