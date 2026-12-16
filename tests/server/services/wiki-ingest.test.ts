import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import { createEventBus } from '../../../src/server/event-bus.ts'
import { WikiIngestRepository } from '../../../src/server/repositories/wiki-ingest.repo.ts'
import { buildApp } from '../../../src/server/app.ts'
import { WikiService } from '../../../src/server/services/wiki/wiki.service.ts'
import { sha256Hex } from '../../../src/server/utils/hash.ts'

const AT = new Date('2026-12-05T10:00:00.000Z')
const NOTE = [
  '---',
  'title: First note',
  '---',
  '',
  '# First note',
  '',
  'The idea is [[second]].'
].join('\n')

async function sourcePage(
  service: WikiService,
  ingest: WikiIngestRepository,
  wikiId: string,
  note = NOTE,
  deduplication: 'content' | 'note' = 'content'
) {
  const staged = await service.freezeSource(wikiId, {
    storageId: 'storage',
    id: 'note',
    path: 'Notes/First note.md',
    text: note
  })
  const operationId = randomUUID()
  ingest.insertOperation({
    id: operationId,
    kind: 'ingest',
    state: 'running',
    phase: 'ingesting',
    requestId: operationId,
    requestDigest: 'digest',
    deduplication,
    wikiIds: [wikiId],
    question: null,
    sourceKind: 'note',
    currentWikiId: wikiId,
    noteRef: {
      storageId: 'storage',
      noteId: 'note',
      path: 'Notes/First note.md'
    },
    sourceId: staged.id,
    sourceOriginId: null,
    sourceFile: staged.file,
    sourceText: staged.text,
    sourceHash: staged.hash,
    sourceNotePath: 'Notes/First note.md',
    presetId: null,
    launch: null,
    sessionId: null,
    requester: null,
    routeProposal: null,
    result: null,
    answerText: null,
    answerHash: null,
    citations: null,
    error: null,
    createdAt: AT.toISOString(),
    startedAt: AT.toISOString(),
    finishedAt: null,
    expiresAt: null
  })
  let offset = 0
  for (;;) {
    const chunk = await service.sourceChunk(operationId, offset)
    offset = chunk.nextOffset
    if (offset >= chunk.total) break
  }
  return { operationId, staged }
}

function drafts(
  ingest: WikiIngestRepository,
  operationId: string,
  wikiId: string
) {
  ingest.putDraft({
    operationId,
    wikiId,
    slug: 'first-note',
    baseHash: null,
    isNew: true,
    payload: {
      title: 'First note',
      type: 'source',
      tags: ['note'],
      sources: [`raw/${ingest.operation(operationId)!.sourceFile}`],
      body: '# First note\n\nSource text.'
    }
  })
  ingest.putDraft({
    operationId,
    wikiId,
    slug: 'second',
    baseHash: null,
    isNew: true,
    payload: {
      title: 'Second',
      type: 'concept',
      tags: [],
      sources: ['first-note'],
      body: '# Second\n\nBack to [[first-note]].'
    }
  })
}

test('a package publishes pages, a snapshot, the index and the log', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wiki-ingest-'))
  const db = createTestDatabase()
  const service = new WikiService({
    db,
    root,
    eventBus: createEventBus(),
    now: () => AT
  })
  t.after(async () => {
    await service.close()
    await rm(root, { recursive: true, force: true })
  })
  const wiki = await service.create(
    { requestId: 'w', name: 'Wiki', language: 'en' },
    'user'
  )
  const ingest = new WikiIngestRepository(db)
  const { operationId, staged } = await sourcePage(service, ingest, wiki.id)
  drafts(ingest, operationId, wiki.id)

  const receipt = await service.publish(operationId, wiki.id)
  assert.deepEqual(receipt.pagesCreated, ['first-note', 'second'])
  assert.equal(receipt.sourceFile, staged.file)
  assert.equal(receipt.logRotated, false)

  const dir = join(root, wiki.dirSlug)
  const raw = await readFile(join(dir, 'raw', staged.file), 'utf8')
  assert.match(raw, /githuman_source:/)
  const page = await service.page(wiki.id, 'second')
  assert.equal(page.valid, true)
  assert.deepEqual(
    page.sources.map(ref => ref.ref),
    ['first-note']
  )
  assert.deepEqual(page.links, [{ slug: 'first-note', resolved: true }])
  const source = await service.snapshot(wiki.id, staged.file)
  assert.equal(source.intact, true)
  assert.equal(source.note?.noteId, 'note')
  const index = await readFile(join(dir, 'index.md'), 'utf8')
  assert.match(index, /\[\[second\|Second\]\]/)
  const log = await readFile(join(dir, 'log.md'), 'utf8')
  assert.match(log, /ingest \|/)
  assert.ok(ingest.sourceByDedup(wiki.id, 'storage', 'note', staged.hash))

  const again = await service.publish(operationId, wiki.id)
  assert.deepEqual(again.pagesCreated, [])
  assert.deepEqual(again.pagesUpdated, [])
  assert.equal(ingest.drafts(operationId, wiki.id).length, 0)
  const folder = await sourcePage(
    service,
    ingest,
    wiki.id,
    'Updated source.',
    'note'
  )
  drafts(ingest, folder.operationId, wiki.id)
  const skipped = await service.publish(folder.operationId, wiki.id)
  assert.equal(skipped.sourceId, receipt.sourceId)
  assert.deepEqual(skipped.pagesCreated, [])
  assert.equal(ingest.drafts(folder.operationId, wiki.id).length, 0)
  assert.equal(ingest.target(folder.operationId, wiki.id)?.state, 'skipped')
})

for (const watchFiles of [false, true]) {
  test(`startup recovery finishes a decided intent (watchFiles=${watchFiles})`, async t => {
    const root = await mkdtemp(join(tmpdir(), 'wiki-ingest-'))
    const db = createTestDatabase()
    const service = new WikiService({
      db,
      root,
      eventBus: createEventBus(),
      now: () => AT
    })
    const wiki = await service.create(
      { requestId: 'w', name: 'Wiki', language: 'en' },
      'user'
    )
    const ingest = new WikiIngestRepository(db)
    const { operationId, staged } = await sourcePage(service, ingest, wiki.id)
    const pageText =
      [
        '---',
        'title: Recovered',
        'type: concept',
        'tags: []',
        'created: 2026-12-05T10:00:00.000Z',
        'updated: 2026-12-05T10:00:00.000Z',
        'sources: [first-note]',
        '---',
        'Recovered body'
      ].join('\n') + '\n'
    const sourceText =
      [
        '---',
        'title: First note',
        'type: source',
        'tags: []',
        'created: 2026-12-05T10:00:00.000Z',
        'updated: 2026-12-05T10:00:00.000Z',
        `sources: [raw/${staged.file}]`,
        '---',
        'Source body'
      ].join('\n') + '\n'
    ingest.insertIntent({
      id: 'intent',
      operationId,
      wikiId: wiki.id,
      files: [
        {
          name: 'recovered.md',
          beforeHash: null,
          afterHash: sha256Hex(pageText),
          text: pageText
        },
        {
          name: 'first-note.md',
          beforeHash: null,
          afterHash: sha256Hex(sourceText),
          text: sourceText
        },
        {
          name: `raw/${staged.file}`,
          beforeHash: null,
          afterHash: sha256Hex(staged.text),
          text: staged.text
        }
      ],
      decision: true,
      state: 'prepared',
      createdAt: AT.toISOString(),
      updatedAt: AT.toISOString()
    })
    await service.close()

    const app = buildApp({
      db,
      projectPath: root,
      wikiDir: root,
      agentPresets: [],
      watchFiles
    })
    t.after(async () => {
      await app.close()
      await rm(root, { recursive: true, force: true })
    })
    const operation = await app.inject(`/api/wiki/operations/${operationId}`)
    assert.equal(operation.statusCode, 200, operation.body)
    assert.equal(operation.json().state, 'completed')
    const page = await app.inject(`/api/wiki/${wiki.id}/pages/recovered`)
    assert.equal(page.statusCode, 200, page.body)
    assert.equal(page.json().title, 'Recovered')
    assert.equal(ingest.intent('intent')?.state, 'committed')
  })
}

test('a foreign file after the decision blocks the wiki until repair', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wiki-ingest-'))
  const db = createTestDatabase()
  const service = new WikiService({
    db,
    root,
    eventBus: createEventBus(),
    now: () => AT
  })
  const wiki = await service.create(
    { requestId: 'w', name: 'Wiki', language: 'en' },
    'user'
  )
  const ingest = new WikiIngestRepository(db)
  const { operationId } = await sourcePage(service, ingest, wiki.id)
  const text =
    '---\ntitle: T\ntype: concept\ntags: []\ncreated: 2026-12-05T10:00:00.000Z\nupdated: 2026-12-05T10:00:00.000Z\nsources: []\n---\nBody\n'
  ingest.insertIntent({
    id: 'intent',
    operationId,
    wikiId: wiki.id,
    files: [
      {
        name: 'foreign.md',
        beforeHash: null,
        afterHash: sha256Hex(text),
        text
      }
    ],
    decision: true,
    state: 'prepared',
    createdAt: AT.toISOString(),
    updatedAt: AT.toISOString()
  })
  await writeFile(join(root, wiki.dirSlug, 'foreign.md'), 'someone else')
  await service.close()

  const recovered = new WikiService({
    db,
    root,
    eventBus: createEventBus(),
    now: () => AT
  })
  t.after(async () => {
    await recovered.close()
    await rm(root, { recursive: true, force: true })
  })
  await recovered.start()
  assert.equal(ingest.intent('intent')?.state, 'prepared')
  const state = db
    .prepare('SELECT state FROM wiki_catalog WHERE id=?')
    .get(wiki.id) as { state: string }
  assert.equal(state.state, 'recovery_required')
  await assert.rejects(
    () => recovered.publish(operationId, wiki.id),
    /conflict/
  )
})

test('an updated source page keeps its historical snapshot', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wiki-ingest-'))
  const db = createTestDatabase()
  const service = new WikiService({
    db,
    root,
    eventBus: createEventBus(),
    now: () => AT
  })
  t.after(async () => {
    await service.close()
    await rm(root, { recursive: true, force: true })
  })
  const wiki = await service.create(
    { requestId: 'w', name: 'Wiki', language: 'en' },
    'user'
  )
  const ingest = new WikiIngestRepository(db)
  const first = await sourcePage(service, ingest, wiki.id)
  drafts(ingest, first.operationId, wiki.id)
  await service.publish(first.operationId, wiki.id)
  const before = await service.page(wiki.id, 'first-note')
  assert.ok(before)

  const second = await sourcePage(
    service,
    ingest,
    wiki.id,
    `${NOTE}\n\nSecond snapshot.`
  )
  ingest.putDraft({
    operationId: second.operationId,
    wikiId: wiki.id,
    slug: 'first-note',
    baseHash: before.hash,
    isNew: false,
    payload: {
      title: 'First note',
      type: 'source',
      tags: ['note'],
      sources: [`raw/${first.staged.file}`],
      body: '# First note\n\nSource text.'
    }
  })
  ingest.putDraft({
    operationId: second.operationId,
    wikiId: wiki.id,
    slug: 'second-note',
    baseHash: null,
    isNew: true,
    payload: {
      title: 'Second note',
      type: 'source',
      tags: ['note'],
      sources: [`raw/${second.staged.file}`],
      body: '# Second note\n\nSecond source text.'
    }
  })

  const receipt = await service.publish(second.operationId, wiki.id)
  assert.deepEqual(receipt.pagesUpdated, ['first-note'])
  assert.deepEqual(receipt.pagesCreated, ['second-note'])
  const after = await service.page(wiki.id, 'first-note')
  assert.deepEqual(
    after.sources.map(source => source.ref),
    [`raw/${first.staged.file}`]
  )
})

test('a source page cannot switch to another raw snapshot', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wiki-ingest-'))
  const db = createTestDatabase()
  const service = new WikiService({
    db,
    root,
    eventBus: createEventBus(),
    now: () => AT
  })
  t.after(async () => {
    await service.close()
    await rm(root, { recursive: true, force: true })
  })
  const wiki = await service.create(
    { requestId: 'w', name: 'Wiki', language: 'en' },
    'user'
  )
  const ingest = new WikiIngestRepository(db)
  const first = await sourcePage(service, ingest, wiki.id)
  drafts(ingest, first.operationId, wiki.id)
  await service.publish(first.operationId, wiki.id)
  const before = await service.page(wiki.id, 'first-note')
  assert.ok(before)

  const second = await sourcePage(
    service,
    ingest,
    wiki.id,
    `${NOTE}\n\nSecond snapshot.`
  )
  ingest.putDraft({
    operationId: second.operationId,
    wikiId: wiki.id,
    slug: 'first-note',
    baseHash: before.hash,
    isNew: false,
    payload: {
      title: 'First note',
      type: 'source',
      tags: ['note'],
      sources: [`raw/${second.staged.file}`],
      body: '# First note\n\nSource text.'
    }
  })
  ingest.putDraft({
    operationId: second.operationId,
    wikiId: wiki.id,
    slug: 'second-note',
    baseHash: null,
    isNew: true,
    payload: {
      title: 'Second note',
      type: 'source',
      tags: ['note'],
      sources: [`raw/${second.staged.file}`],
      body: '# Second note\n\nSecond source text.'
    }
  })
  await assert.rejects(
    () => service.publish(second.operationId, wiki.id),
    /must keep its original raw snapshot/
  )

  ingest.clearDrafts(second.operationId, wiki.id)
  ingest.putDraft({
    operationId: second.operationId,
    wikiId: wiki.id,
    slug: 'first-note',
    baseHash: before.hash,
    isNew: false,
    payload: {
      title: 'First note',
      type: 'source',
      tags: ['note'],
      sources: [`raw/${first.staged.file}`],
      body: '# First note\n\nSource text.'
    }
  })
  await assert.rejects(
    () => service.publish(second.operationId, wiki.id),
    /no new source page for raw\//
  )
  const after = await service.page(wiki.id, 'first-note')
  assert.deepEqual(
    after.sources.map(source => source.ref),
    [`raw/${first.staged.file}`]
  )
})

test('a package rejects a missing read, a broken link and a foreign base hash', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wiki-ingest-'))
  const db = createTestDatabase()
  const service = new WikiService({
    db,
    root,
    eventBus: createEventBus(),
    now: () => AT
  })
  t.after(async () => {
    await service.close()
    await rm(root, { recursive: true, force: true })
  })
  const wiki = await service.create(
    { requestId: 'w', name: 'Wiki', language: 'en' },
    'user'
  )
  const ingest = new WikiIngestRepository(db)
  const { operationId } = await sourcePage(service, ingest, wiki.id)
  drafts(ingest, operationId, wiki.id)
  ingest.markRead(operationId, ingest.operation(operationId)!.sourceId!, 0)
  ingest.transaction(() => {
    const statement = db.prepare(
      'DELETE FROM wiki_source_reads WHERE operation_id=?'
    )
    statement.run(operationId)
  })
  await assert.rejects(
    () => service.publish(operationId, wiki.id),
    /not fully read/
  )

  // Full read again; a new draft points to a missing page.
  let offset = 0
  for (;;) {
    const chunk = await service.sourceChunk(operationId, offset)
    offset = chunk.nextOffset
    if (offset >= chunk.total) break
  }
  ingest.putDraft({
    operationId,
    wikiId: wiki.id,
    slug: 'broken',
    baseHash: null,
    isNew: true,
    payload: {
      title: 'Broken',
      type: 'concept',
      tags: [],
      sources: ['first-note'],
      body: '[[missing]]'
    }
  })
  await assert.rejects(
    () => service.publish(operationId, wiki.id),
    /links to the missing page/
  )

  ingest.clearDrafts(operationId, wiki.id)
  drafts(ingest, operationId, wiki.id)
  const page = join(root, wiki.dirSlug, 'second.md')
  await writeFile(page, 'external')
  await assert.rejects(
    () => service.publish(operationId, wiki.id),
    /appeared while the package was prepared/
  )
})
