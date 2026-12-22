import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildApp } from '../../../src/server/app.ts'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import type {
  Wiki,
  WikiList,
  WikiPage,
  WikiPages,
  WikiSearchResult,
  WikiSnapshot
} from '../../../src/shared/wiki/types.ts'
import { sha256Hex } from '../../../src/server/utils/hash.ts'
import { runCheck, runCheckOperation } from '../helpers/wiki-check.ts'

async function setup(t: TestContext) {
  const project = await mkdtemp(join(tmpdir(), 'wiki-routes-'))
  const db = createTestDatabase()
  const app = buildApp({ projectPath: project, db })
  t.after(async () => {
    await app.close()
    await rm(project, { recursive: true, force: true })
  })
  const root = join(project, '.githuman', 'wiki')
  async function create(name: string, extra: Record<string, unknown> = {}) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/wiki',
      payload: { requestId: `req-${name}`, name, language: 'en', ...extra }
    })
    assert.equal(response.statusCode, 201, response.body)
    return response.json<Wiki>()
  }
  return { app, project, root, db, create }
}

function page(title: string, type: string, sources: string[], body: string) {
  return [
    '---',
    `title: ${title}`,
    `type: ${type}`,
    'tags: [t]',
    'created: 2026-12-01T10:00:00Z',
    'updated: 2026-12-02T10:00:00Z',
    `sources: [${sources.join(', ')}]`,
    '---',
    body
  ].join('\n')
}

test('create initializes a portable directory and is idempotent by requestId', async t => {
  const { app, root, create } = await setup(t)
  const wiki = await create('Моя вики', { description: 'd', newPageLimit: 3 })
  assert.equal(wiki.dirSlug, 'moya-viki')
  assert.equal(wiki.revision, 1)
  assert.equal(wiki.newPageLimit, 3)
  const dir = join(root, wiki.dirSlug)
  assert.deepEqual((await readdir(dir)).sort(), [
    '.githuman-wiki.json',
    '.obsidian',
    'index.md',
    'log.md',
    'raw'
  ])
  assert.match(
    await readFile(join(dir, 'log.md'), 'utf8'),
    /^## \[\d{4}-\d{2}-\d{2}\] init \| Моя вики$/m
  )
  const metadata = JSON.parse(
    await readFile(join(dir, '.githuman-wiki.json'), 'utf8')
  )
  assert.equal(metadata.id, wiki.id)
  assert.equal(metadata.language, 'en')

  const again = await create('Моя вики', { description: 'd', newPageLimit: 3 })
  assert.equal(again.id, wiki.id)
  const changed = await app.inject({
    method: 'POST',
    url: '/api/wiki',
    payload: { requestId: 'req-Моя вики', name: 'Other', language: 'en' }
  })
  assert.equal(changed.statusCode, 409)
  const duplicate = await app.inject({
    method: 'POST',
    url: '/api/wiki',
    payload: { requestId: 'other', name: 'МОЯ ВИКИ', language: 'ru' }
  })
  assert.equal(duplicate.statusCode, 409)
  assert.equal(duplicate.json().code, 'GHT_WIKI_CONFLICT')

  const list = (await app.inject('/api/wiki')).json<WikiList>()
  assert.deepEqual(
    list.wikis.map(item => item.id),
    [wiki.id]
  )
  assert.equal(list.root, root)
})

test('directory slugs avoid collisions with the catalog and foreign directories', async t => {
  const { root, create } = await setup(t)
  await mkdir(join(root, 'notes'), { recursive: true })
  const a = await create('Notes')
  const b = await create('Notes!')
  const c = await create('🚀')
  assert.equal(a.dirSlug, 'notes-2')
  assert.equal(b.dirSlug, 'notes-3')
  assert.equal(c.dirSlug, 'wiki')
})

test('field limits are enforced', async t => {
  const { app } = await setup(t)
  for (const payload of [
    { requestId: 'a', name: '', language: 'en' },
    { requestId: 'a', name: 'x'.repeat(121), language: 'en' },
    { requestId: 'a', name: 'x', language: 'de' },
    { requestId: 'a', name: 'x', language: 'en', newPageLimit: 0 },
    { requestId: 'a', name: 'x', language: 'en', newPageLimit: 101 },
    { requestId: 'a', name: 'x', language: 'en', description: 'd'.repeat(2001) }
  ]) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/wiki',
      payload
    })
    assert.equal(response.statusCode, 400, JSON.stringify(payload))
  }
  const emoji = await app.inject({
    method: 'POST',
    url: '/api/wiki',
    payload: { requestId: 'e', name: '🙂'.repeat(120), language: 'en' }
  })
  assert.equal(emoji.statusCode, 201)
})

test('external pages are projected with links, backlinks, sources and search', async t => {
  const { app, root, create } = await setup(t)
  const wiki = await create('Knowledge', { language: 'ru' })
  const dir = join(root, wiki.dirSlug)
  const snapshotBody = 'Исходный текст заметки\n'
  await writeFile(
    join(dir, 'raw', '2026-12-01-note.md'),
    `---\ngithuman_source:\n  noteId: n1\n  storageId: s1\n  path: a.md\n  hash: ${sha256Hex(snapshotBody)}\n  ingestedAt: 2026-12-01T10:00:00Z\n---\n${snapshotBody}`
  )
  await writeFile(
    join(dir, 'src-note.md'),
    page(
      'Заметка-источник',
      'source',
      ['raw/2026-12-01-note.md'],
      'Про [[alpha]].'
    )
  )
  await writeFile(
    join(dir, 'alpha.md'),
    page('Альфа', 'concept', ['src-note'], 'Ёжики и [[missing]] и `[[code]]`.')
  )
  await writeFile(join(dir, 'broken.md'), '---\ntitle: [\n---\nlinks [[alpha]]')
  await writeFile(
    join(dir, 'Bad Name.md'),
    page('Bad', 'concept', ['src-note'], 'x')
  )
  await symlink(join(dir, 'alpha.md'), join(dir, 'link.md'))

  const result = await runCheck(app, wiki.id)
  assert.equal(result.indexRebuilt, true)
  const codes = result.findings.map(
    item => `${item.code}:${item.slug ?? ''}:${item.target ?? ''}`
  )
  assert.ok(codes.includes('broken_link:alpha:missing'), codes.join('\n'))
  assert.ok(codes.includes('invalid_page:broken:'))
  assert.ok(codes.includes('invalid_page:Bad Name:'))
  assert.ok(codes.includes('invalid_page:link:'))
  assert.ok(
    !codes.some(code => code.startsWith('broken_link:broken')),
    'invalid pages are diagnostic only'
  )
  assert.ok(codes.includes('orphan:src-note:'))
  assert.ok(!codes.includes('orphan:alpha:'), 'src-note links to alpha')
  assert.ok(!codes.some(code => code.startsWith('raw_integrity')))

  const index = await readFile(join(dir, 'index.md'), 'utf8')
  assert.match(index, /^# Оглавление/)
  assert.match(index, /## Источники\n\n- \[\[src-note\|Заметка-источник\]\]/)
  assert.match(
    await readFile(join(dir, 'log.md'), 'utf8'),
    /check \| index rebuilt/
  )
  const second = await runCheck(app, wiki.id)
  assert.equal(second.indexRebuilt, false)

  const pages = (
    await app.inject(`/api/wiki/${wiki.id}/pages?limit=100`)
  ).json<WikiPages>()
  assert.deepEqual(
    pages.pages
      .filter(item => item.system)
      .map(item => item.slug)
      .sort(),
    ['index', 'log']
  )
  assert.equal(pages.pages.find(item => item.slug === 'broken')?.valid, false)

  const alpha = (
    await app.inject(`/api/wiki/${wiki.id}/pages/alpha`)
  ).json<WikiPage>()
  assert.equal(alpha.title, 'Альфа')
  assert.deepEqual(alpha.backlinks, [
    { slug: 'src-note', title: 'Заметка-источник' }
  ])
  assert.deepEqual(alpha.links, [{ slug: 'missing', resolved: false }])
  assert.deepEqual(alpha.sources, [
    { ref: 'src-note', kind: 'page', exists: true }
  ])
  const source = (
    await app.inject(`/api/wiki/${wiki.id}/pages/src-note`)
  ).json<WikiPage>()
  assert.deepEqual(source.sources, [
    { ref: 'raw/2026-12-01-note.md', kind: 'snapshot', exists: true }
  ])

  const snapshot = (
    await app.inject(`/api/wiki/${wiki.id}/raw/2026-12-01-note.md`)
  ).json<WikiSnapshot>()
  assert.equal(snapshot.intact, true)
  assert.deepEqual(snapshot.note, {
    storageId: 's1',
    noteId: 'n1',
    path: 'a.md',
    exists: false
  })
  assert.equal(
    (await app.inject(`/api/wiki/${wiki.id}/raw/..%2Findex.md`)).statusCode,
    400
  )

  const hits = (
    await app.inject(`/api/wiki/search?q=${encodeURIComponent('ежики')}`)
  ).json<WikiSearchResult>()
  assert.deepEqual(
    hits.items.map(item => item.slug),
    ['alpha']
  )
  assert.equal(hits.items[0]?.wikiId, wiki.id)
  const short = (
    await app.inject(`/api/wiki/search?q=${encodeURIComponent('аль')}`)
  ).json<WikiSearchResult>()
  assert.deepEqual(
    short.items.map(item => item.slug),
    ['alpha']
  )
  const none = (
    await app.inject(`/api/wiki/search?q=broken`)
  ).json<WikiSearchResult>()
  assert.deepEqual(none.items, [], 'invalid pages stay out of search')

  await rm(join(dir, 'alpha.md'))
  await runCheck(app, wiki.id)
  const gone = (
    await app.inject(`/api/wiki/search?q=${encodeURIComponent('ежики')}`)
  ).json<WikiSearchResult>()
  assert.deepEqual(gone.items, [])
})

test('provenance findings cover foreign, missing and tampered sources', async t => {
  const { app, root, create } = await setup(t)
  const wiki = await create('Prov')
  const dir = join(root, wiki.dirSlug)
  await writeFile(
    join(dir, 'raw', 'snap.md'),
    '---\ngithuman_source:\n  hash: deadbeef\n---\nbody'
  )
  await writeFile(
    join(dir, 's1.md'),
    page('S1', 'source', ['raw/missing.md'], '[[c1]]')
  )
  await writeFile(
    join(dir, 's2.md'),
    page('S2', 'source', ['raw/snap.md'], '[[c1]] [[s1]]')
  )
  await writeFile(
    join(dir, 'c1.md'),
    page('C1', 'concept', ['c2', '../etc'], '[[s2]]')
  )
  await writeFile(join(dir, 'c2.md'), page('C2', 'concept', [], '[[c1]]'))
  const findings = (await runCheck(app, wiki.id)).findings
  const codes = findings.map(
    item => `${item.code}:${item.slug ?? ''}:${item.target ?? ''}`
  )
  assert.ok(codes.includes('invalid_provenance:s1:raw/missing.md'))
  assert.ok(
    codes.includes('invalid_provenance:c1:c2'),
    'a non-source page is not provenance'
  )
  assert.ok(codes.includes('invalid_provenance:c1:../etc'))
  assert.ok(codes.includes('missing_provenance:c2:'))
  assert.ok(codes.includes('raw_integrity::raw/snap.md'))
  assert.ok(codes.includes('merge_candidate:c2:'))
})

test('update uses the revision, keeps the language and rewrites the export', async t => {
  const { app, root, create } = await setup(t)
  const wiki = await create('Upd')
  const response = await app.inject({
    method: 'PATCH',
    url: `/api/wiki/${wiki.id}`,
    payload: {
      expectedRevision: 1,
      name: 'Renamed',
      instructions: 'Be brief',
      newPageLimit: 5
    }
  })
  assert.equal(response.statusCode, 200, response.body)
  const updated = response.json<Wiki>()
  assert.equal(updated.revision, 2)
  assert.equal(updated.dirSlug, wiki.dirSlug, 'the directory keeps its name')
  const metadata = JSON.parse(
    await readFile(join(root, wiki.dirSlug, '.githuman-wiki.json'), 'utf8')
  )
  assert.equal(metadata.name, 'Renamed')
  assert.equal(metadata.instructions, 'Be brief')
  const stale = await app.inject({
    method: 'PATCH',
    url: `/api/wiki/${wiki.id}`,
    payload: { expectedRevision: 1, name: 'Again' }
  })
  assert.equal(stale.statusCode, 409)
  const language = await app.inject({
    method: 'PATCH',
    url: `/api/wiki/${wiki.id}`,
    payload: { expectedRevision: 2, language: 'ru' }
  })
  // Fastify drops unknown body fields; the language stays as created.
  assert.equal(language.json<Wiki>().language, 'en')
})

test('delete requires the current name and revision', async t => {
  const { app, root, create } = await setup(t)
  const wiki = await create('Gone')
  const outside = await mkdtemp(join(tmpdir(), 'wiki-outside-'))
  t.after(() => rm(outside, { recursive: true, force: true }))
  await writeFile(join(outside, 'keep.md'), 'keep')
  await symlink(outside, join(root, wiki.dirSlug, 'escape'))
  const url = (name: string, revision: number) =>
    `/api/wiki/${wiki.id}?confirmName=${encodeURIComponent(name)}&expectedRevision=${revision}`
  await app.inject({
    method: 'PATCH',
    url: `/api/wiki/${wiki.id}`,
    payload: { expectedRevision: 1, name: 'Renamed' }
  })
  assert.equal(
    (await app.inject({ method: 'DELETE', url: url('Gone', 2) })).statusCode,
    400
  )
  assert.equal(
    (await app.inject({ method: 'DELETE', url: url('Renamed', 1) })).statusCode,
    409
  )
  assert.equal(
    (await app.inject({ method: 'DELETE', url: url('Renamed', 2) })).statusCode,
    204
  )
  assert.deepEqual(
    await readdir(root).then(names =>
      names.filter(name => !name.startsWith('.githuman-wiki-root'))
    ),
    []
  )
  assert.equal(
    await readFile(join(outside, 'keep.md'), 'utf8'),
    'keep',
    'deletion does not follow symlinks'
  )
  assert.equal((await app.inject(`/api/wiki/${wiki.id}`)).statusCode, 404)
})

test('a symlinked wiki directory is refused, not followed', async t => {
  const { app, root, create } = await setup(t)
  const wiki = await create('Sym')
  const outside = await mkdtemp(join(tmpdir(), 'wiki-sym-'))
  t.after(() => rm(outside, { recursive: true, force: true }))
  await writeFile(
    join(outside, 'secret.md'),
    page('Secret', 'concept', [], 'secret')
  )
  await rm(join(root, wiki.dirSlug), { recursive: true })
  await symlink(outside, join(root, wiki.dirSlug))
  const operation = await runCheckOperation(app, wiki.id)
  assert.equal(operation.state, 'failed')
  assert.equal(operation.check, null)
  assert.ok(operation.error)
})

test('restart recovers provisioning and deleting rows and cleans staging', async t => {
  const project = await mkdtemp(join(tmpdir(), 'wiki-recover-'))
  t.after(() => rm(project, { recursive: true, force: true }))
  const db = createTestDatabase()
  const first = buildApp({ projectPath: project, db })
  const created = await first.inject({
    method: 'POST',
    url: '/api/wiki',
    payload: { requestId: 'a', name: 'Keep', language: 'en' }
  })
  const keep = created.json<Wiki>()
  const doomed = (
    await first.inject({
      method: 'POST',
      url: '/api/wiki',
      payload: { requestId: 'b', name: 'Doomed', language: 'en' }
    })
  ).json<Wiki>()
  await first.close()
  const root = join(project, '.githuman', 'wiki')
  db.prepare("UPDATE wiki_catalog SET state='deleting' WHERE id=?").run(
    doomed.id
  )
  db.prepare(
    "INSERT INTO wiki_catalog(id,request_id,request_digest,dir_slug,name,name_key,description,language,instructions,new_page_limit,revision,state,created_at,updated_at) VALUES('11111111-1111-4111-8111-111111111111','c','x','half','Half','half','','en','',8,1,'provisioning','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')"
  ).run()
  await mkdir(join(root, '.staging-22222222-2222-4222-8222-222222222222'), {
    recursive: true
  })
  const ignored = [
    '.staging-' + '-'.repeat(36),
    '.deleting-' + 'f'.repeat(36),
    '.staging-22222222-2222-0222-8222-222222222222',
    '.deleting-22222222-2222-4222-7222-222222222222'
  ]
  for (const name of ignored) await mkdir(join(root, name))
  await writeFile(join(root, keep.dirSlug, '.githuman-wiki.json'), 'corrupt')

  const second = buildApp({ projectPath: project, db })
  t.after(() => second.close())
  const list = (await second.inject('/api/wiki')).json<WikiList>()
  assert.deepEqual(list.wikis.map(wiki => wiki.name).sort(), ['Half', 'Keep'])
  const names = await readdir(root)
  assert.ok(!names.includes(doomed.dirSlug))
  assert.ok(names.includes('half'))
  assert.ok(!names.includes('.staging-22222222-2222-4222-8222-222222222222'))
  for (const name of ignored) assert.ok(names.includes(name), name)
  const metadata = JSON.parse(
    await readFile(join(root, keep.dirSlug, '.githuman-wiki.json'), 'utf8')
  )
  assert.equal(metadata.id, keep.id, 'the catalog restores the export')
})

test('a second server with the same root refuses wiki access', async t => {
  const project = await mkdtemp(join(tmpdir(), 'wiki-owner-'))
  t.after(() => rm(project, { recursive: true, force: true }))
  const first = buildApp({ projectPath: project })
  t.after(() => first.close())
  assert.equal(
    (
      await first.inject({
        method: 'POST',
        url: '/api/wiki',
        payload: { requestId: 'a', name: 'A', language: 'en' }
      })
    ).statusCode,
    201
  )
  const second = buildApp({ projectPath: project })
  t.after(() => second.close())
  const response = await second.inject('/api/wiki')
  assert.equal(response.statusCode, 423)
  assert.equal(response.json().code, 'GHT_WIKI_ROOT_LOCKED')
})

test('pagination of the page list uses a cursor', async t => {
  const { app, root, create } = await setup(t)
  const wiki = await create('Many')
  for (let i = 0; i < 5; i++) {
    await writeFile(
      join(root, wiki.dirSlug, `p${i}.md`),
      page(`P${i}`, 'concept', [], 'x')
    )
  }
  await runCheck(app, wiki.id)
  const seen: string[] = []
  let cursor: string | null = null
  do {
    const query: string = cursor ? `&cursor=${cursor}` : ''
    const body: WikiPages = (
      await app.inject(`/api/wiki/${wiki.id}/pages?limit=2${query}`)
    ).json<WikiPages>()
    seen.push(...body.pages.map(item => item.slug))
    cursor = body.nextCursor
  } while (cursor)
  assert.equal(seen.length, 7)
  assert.equal(
    (await app.inject(`/api/wiki/${wiki.id}/pages?limit=101`)).statusCode,
    400
  )
})

test('check restores a missing title from H1 and keeps the dates', async t => {
  const { app, root, create } = await setup(t)
  const wiki = await create('Titles')
  const dir = join(root, wiki.dirSlug)
  const untitled = [
    '---',
    'type: concept',
    'tags: []',
    'created: 2026-12-01T10:00:00Z',
    'updated: 2026-12-02T10:00:00Z',
    'sources: []',
    '---',
    '# Restored title',
    '',
    'Text.'
  ].join('\n')
  await writeFile(join(dir, 'untitled.md'), untitled)
  // No H1: the page stays a finding and the file stays as it is.
  const noHeading = untitled.replace('# Restored title', 'No heading')
  await writeFile(join(dir, 'no-heading.md'), noHeading)
  // Another defect besides the title: the check does not guess.
  const twoDefects = untitled.replace('type: concept\n', '')
  await writeFile(join(dir, 'two-defects.md'), twoDefects)

  const result = await runCheck(app, wiki.id)
  assert.deepEqual(result.fixedPages, ['untitled'])
  const fixed = await readFile(join(dir, 'untitled.md'), 'utf8')
  assert.match(fixed, /^title: "Restored title"$/m)
  assert.match(fixed, /^created: 2026-12-01T10:00:00Z$/m)
  assert.match(fixed, /^updated: 2026-12-02T10:00:00Z$/m)
  assert.ok(fixed.endsWith('\n# Restored title\n\nText.'), fixed)
  assert.equal(await readFile(join(dir, 'no-heading.md'), 'utf8'), noHeading)
  assert.equal(await readFile(join(dir, 'two-defects.md'), 'utf8'), twoDefects)
  const codes = result.findings.map(item => `${item.code}:${item.slug}`)
  assert.ok(!codes.includes('invalid_page:untitled'), codes.join('\n'))
  assert.ok(codes.includes('invalid_page:no-heading'))
  assert.ok(codes.includes('invalid_page:two-defects'))
  assert.match(
    await readFile(join(dir, 'log.md'), 'utf8'),
    /check \| title fixed: untitled/
  )
  const again = await runCheck(app, wiki.id)
  assert.deepEqual(again.fixedPages, [])
})

test('a repeated requestId replays the same check and other input conflicts', async t => {
  const { app, create } = await setup(t)
  const first = await create('First')
  const second = await create('Second')
  const payload = { requestId: 'check-replay' }
  const started = await app.inject({
    method: 'POST',
    url: `/api/wiki/${first.id}/check`,
    payload
  })
  assert.equal(started.statusCode, 202, started.body)
  const replay = await app.inject({
    method: 'POST',
    url: `/api/wiki/${first.id}/check`,
    payload
  })
  assert.equal(replay.statusCode, 202)
  assert.equal(replay.json().id, started.json().id)
  const conflict = await app.inject({
    method: 'POST',
    url: `/api/wiki/${second.id}/check`,
    payload
  })
  assert.equal(conflict.statusCode, 409, conflict.body)
  // A check is readable only through its own wiki.
  const foreign = await app.inject(
    `/api/wiki/${second.id}/check/${started.json().id}`
  )
  assert.equal(foreign.statusCode, 404, foreign.body)
  const own = await app.inject(
    `/api/wiki/${first.id}/check/${started.json().id}`
  )
  assert.equal(own.statusCode, 200)
})

test('the last report and its findings are readable and paged', async t => {
  const { app, root, create } = await setup(t)
  const wiki = await create('Reports')
  const dir = join(root, wiki.dirSlug)
  const before = await app.inject(`/api/wiki/${wiki.id}/lint-report`)
  assert.equal(before.statusCode, 404, before.body)
  await writeFile(
    join(dir, 'a.md'),
    page('A', 'concept', [], 'Links [[x1]] and [[x2]].')
  )
  await writeFile(join(dir, 'b.md'), page('B', 'concept', [], 'Links [[x3]].'))
  await runCheck(app, wiki.id)

  const report = (await app.inject(`/api/wiki/${wiki.id}/lint-report`)).json()
  assert.deepEqual(Object.keys(report).sort(), [
    'analysisStartedAt',
    'committed',
    'createdAt',
    'edits',
    'kind',
    'operationId',
    'postTotal',
    'preTotal',
    'semanticStatus',
    'semanticText',
    'stale',
    'wikiId'
  ])
  assert.equal(report.kind, 'structure')
  assert.equal(report.stale, false)
  assert.equal(report.semanticStatus, 'none')
  assert.ok(report.postTotal >= 3)

  const first = (
    await app.inject(
      `/api/wiki/${wiki.id}/lint-report/findings?phase=post&limit=2`
    )
  ).json()
  assert.equal(first.findings.length, 2)
  assert.equal(first.nextOffset, 2)
  assert.equal(first.total, report.postTotal)
  const rest = (
    await app.inject(
      `/api/wiki/${wiki.id}/lint-report/findings?phase=post&offset=2&limit=100`
    )
  ).json()
  assert.equal(rest.nextOffset, null)
  assert.equal(first.findings.length + rest.findings.length, first.total)
  const bad = await app.inject(
    `/api/wiki/${wiki.id}/lint-report/findings?phase=later`
  )
  assert.equal(bad.statusCode, 400)

  // A page change marks the report stale; the report itself stays.
  await writeFile(join(dir, 'c.md'), page('C', 'concept', [], 'New page.'))
  const stale = (await app.inject(`/api/wiki/${wiki.id}/lint-report`)).json()
  assert.equal(stale.stale, true)
  assert.equal(stale.operationId, report.operationId)
})

test('graph route returns compact directed graph data and handles missing wiki', async t => {
  const { app, root, create } = await setup(t)
  const wiki = await create('Graph')
  const dir = join(root, wiki.dirSlug)
  await writeFile(
    join(dir, 'a.md'),
    page('A', 'entity', [], '# A\n[[b#heading]] [[b|label]]')
  )
  await writeFile(join(dir, 'b.md'), page('B', 'concept', [], '# B\n[[a]]'))
  await runCheck(app, wiki.id)
  const response = await app.inject(`/api/wiki/${wiki.id}/graph`)
  assert.equal(response.statusCode, 200, response.body)
  const graph = response.json()
  const a = graph.nodes.findIndex((node: { slug: string }) => node.slug === 'a')
  const b = graph.nodes.findIndex((node: { slug: string }) => node.slug === 'b')
  assert.ok(a >= 0 && b >= 0)
  assert.ok(
    graph.links.some(
      ([source, target]: number[]) => source === a && target === b
    )
  )
  assert.ok(
    graph.links.some(
      ([source, target]: number[]) => source === b && target === a
    )
  )
  const missing = await app.inject(
    '/api/wiki/00000000-0000-4000-8000-000000000000/graph'
  )
  assert.equal(missing.statusCode, 404)
})
