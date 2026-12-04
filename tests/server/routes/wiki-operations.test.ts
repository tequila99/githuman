import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildApp } from '../../../src/server/app.ts'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import type { NotesIndex } from '../../../src/shared/notes/types.ts'
import type { Wiki, WikiOperation } from '../../../src/shared/wiki/types.ts'

async function setup(t: TestContext) {
  const project = await mkdtemp(join(tmpdir(), 'wiki-operations-route-'))
  const app = buildApp({
    projectPath: project,
    db: createTestDatabase(),
    agentPresets: []
  })
  t.after(async () => {
    await app.close()
    await rm(project, { recursive: true, force: true })
  })
  return { app }
}

test('an ingest starts without a template and waits for the librarian choice', async t => {
  const { app } = await setup(t)
  await app.inject({
    method: 'POST',
    url: '/api/notes/document',
    payload: { path: 'Note.md', text: '---\ntitle: Note\n---\n\nBody' }
  })
  const index = (await app.inject('/api/notes')).json<NotesIndex>()
  const note = index.entries.find(entry => entry.path === 'Note.md')
  assert.ok(note?.id && index.storageId)
  const wiki = (
    await app.inject({
      method: 'POST',
      url: '/api/wiki',
      payload: { requestId: 'w', name: 'Wiki', language: 'en' }
    })
  ).json<Wiki>()
  const created = await app.inject({
    method: 'POST',
    url: '/api/wiki/operations',
    payload: {
      requestId: 'op',
      kind: 'ingest',
      note: { storageId: index.storageId, noteId: note.id },
      wikiIds: [wiki.id]
    }
  })
  assert.equal(created.statusCode, 201, created.body)
  const operation = created.json<WikiOperation>()
  assert.equal(operation.state, 'awaiting_choice')
  assert.equal(operation.note?.noteId, note.id)
  const list = await app.inject('/api/wiki/operations?active=true')
  assert.deepEqual(
    list
      .json<{ operations: WikiOperation[] }>()
      .operations.map(item => item.id),
    [operation.id]
  )
  const cancelled = await app.inject({
    method: 'POST',
    url: `/api/wiki/operations/${operation.id}/cancel`
  })
  assert.equal(cancelled.json<WikiOperation>().state, 'cancelled')
})

test('a query needs an active wiki and rejects an empty explicit scope', async t => {
  const { app } = await setup(t)
  const empty = await app.inject({
    method: 'POST',
    url: '/api/wiki/queries',
    payload: { requestId: 'q', question: 'What is here?' }
  })
  assert.equal(empty.statusCode, 400)
  assert.equal(empty.json<{ code: string }>().code, 'GHT_WIKI_NO_WIKIS')

  const wiki = (
    await app.inject({
      method: 'POST',
      url: '/api/wiki',
      payload: { requestId: 'w', name: 'Wiki', language: 'ru' }
    })
  ).json<Wiki>()
  const invalid = await app.inject({
    method: 'POST',
    url: '/api/wiki/queries',
    payload: { requestId: 'q0', question: '?', wikiIds: [] }
  })
  assert.equal(invalid.statusCode, 400)

  const created = await app.inject({
    method: 'POST',
    url: '/api/wiki/queries',
    payload: { requestId: 'q1', question: 'Что здесь есть?' }
  })
  assert.equal(created.statusCode, 201, created.body)
  const operation = created.json<WikiOperation>()
  assert.equal(operation.kind, 'query')
  assert.equal(operation.state, 'awaiting_choice')
  assert.deepEqual(operation.wikiIds, [wiki.id])
  assert.equal(operation.question, 'Что здесь есть?')
  assert.equal(operation.answer, null)
})
