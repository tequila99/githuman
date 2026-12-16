import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import { createEventBus } from '../../../src/server/event-bus.ts'
import { WikiService } from '../../../src/server/services/wiki/wiki.service.ts'
import { WikiOperationsService } from '../../../src/server/services/wiki/wiki-operations.service.ts'
import { NotesService } from '../../../src/server/services/notes.service.ts'
import { AgentTemplateService } from '../../../src/server/services/agent-template.service.ts'
import {
  WikiIngestRepository,
  type WikiOperationRow
} from '../../../src/server/repositories/wiki-ingest.repo.ts'
import type { AgentSessionRegistry } from '../../../src/server/services/agent/session-registry.ts'
import type { WikiLintFinding } from '../../../src/shared/wiki/types.ts'

const SESSION = 'lint-session'
const NOW = '2026-12-07T12:00:00.000Z'

function page(title: string, body: string) {
  return `---\ntitle: ${title}\ntype: concept\ntags: []\ncreated: 2026-12-01T10:00:00Z\nupdated: 2026-12-02T10:00:00Z\nsources: [src]\n---\n${body}`
}

async function setup(t: TestContext, phase = 'linting', kind = 'lint') {
  const project = await mkdtemp(join(tmpdir(), 'wiki-lint-tools-'))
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
  const registry = {
    listPresets: () => [],
    get: () => undefined,
    close: () => false
  } as unknown as AgentSessionRegistry
  const service = new WikiOperationsService({
    db,
    wiki,
    notes,
    registry,
    templates: new AgentTemplateService(db, () => []),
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
  const dir = join(project, 'wiki', target.dirSlug)
  await writeFile(
    join(dir, 'src.md'),
    page('Src', 'Source page.')
      .replace('type: concept', 'type: source')
      .replace('sources: [src]', 'sources: [raw/snap.md]')
  )
  await writeFile(
    join(dir, 'alpha.md'),
    page('Alpha', 'See [[alhpa-typo|Beta]] and [[alhpa-typo]].')
  )
  await writeFile(join(dir, 'beta.md'), page('Beta', 'Beta text [[alpha]].'))
  await writeFile(join(dir, 'lonely.md'), page('Lonely', 'Nobody links here.'))
  const repo = new WikiIngestRepository(db)
  const operation: WikiOperationRow = {
    id: '11111111-1111-4111-8111-111111111111',
    kind: kind as WikiOperationRow['kind'],
    state: 'running',
    phase,
    requestId: 'lint-op',
    requestDigest: 'digest',
    deduplication: 'content',
    wikiIds: [target.id],
    question: null,
    sourceKind: 'note',
    currentWikiId: target.id,
    noteRef: null,
    sourceId: null,
    sourceOriginId: null,
    sourceFile: null,
    sourceText: null,
    sourceHash: null,
    sourceNotePath: null,
    presetId: null,
    launch: null,
    sessionId: SESSION,
    requester: null,
    routeProposal: null,
    result: null,
    answerText: null,
    answerHash: null,
    citations: null,
    error: null,
    createdAt: NOW,
    startedAt: NOW,
    finishedAt: null,
    expiresAt: null
  }
  repo.insertOperation(operation)
  repo.putTarget({
    operationId: operation.id,
    wikiId: target.id,
    state: 'running',
    phase: 'running',
    sourceId: null,
    receipt: null,
    error: null,
    updatedAt: NOW
  })
  const base = { operationId: operation.id, wikiId: target.id }
  const findings = async (extra: { offset?: number; limit?: number } = {}) =>
    (await service.lintFindings({ ...base, ...extra }, SESSION)) as {
      total: number
      nextOffset: number | null
      findings: WikiLintFinding[]
    }
  return { service, repo, base, findings }
}

test('lint_findings returns ranges, hashes and pages of findings', async t => {
  const { findings } = await setup(t)
  const all = await findings()
  const broken = all.findings.find(
    item => item.code === 'broken_link' && item.slug === 'alpha'
  )
  assert.ok(broken)
  assert.equal(broken.target, 'alhpa-typo')
  assert.ok(broken.baseHash)
  assert.deepEqual(
    broken.ranges.map(range => range.text),
    ['[[alhpa-typo|Beta]]', '[[alhpa-typo]]']
  )
  assert.ok(
    all.findings.some(item => item.code === 'orphan' && item.slug === 'lonely')
  )
  const first = await findings({ limit: 1 })
  assert.equal(first.findings.length, 1)
  assert.equal(first.nextOffset, 1)
  assert.equal(first.total, all.total)
  const last = await findings({ offset: all.total - 1, limit: 5 })
  assert.equal(last.nextOffset, null)
})

test('edit_page stages one draft from structural edits only', async t => {
  const { service, repo, base, findings } = await setup(t)
  const broken = (await findings()).findings.find(
    item => item.code === 'broken_link'
  )!
  const [first, second] = broken.ranges
  const edited = await service.editPage(
    {
      ...base,
      slug: 'alpha',
      baseHash: broken.baseHash!,
      edits: [
        {
          kind: 'replace_link',
          start: first.start,
          end: first.end,
          expected: first.text,
          replacement: '[[beta|Beta]]'
        },
        {
          kind: 'replace_link',
          start: second.start,
          end: second.end,
          expected: second.text,
          replacement: '[[beta]]'
        },
        { kind: 'add_see_also', targets: ['lonely'] }
      ]
    },
    SESSION
  )
  assert.deepEqual(edited, {
    slug: 'alpha',
    edits: 3,
    baseHash: broken.baseHash
  })
  const draft = repo.draft(base.operationId, base.wikiId, 'alpha')
  assert.equal(draft?.isNew, false)
  assert.equal(draft?.baseHash, broken.baseHash)
  assert.equal(
    draft?.payload.body,
    'See [[beta|Beta]] and [[beta]].\n\n## See Also\n\n- [[lonely]]\n'
  )
  // Metadata stays as the page had it.
  assert.deepEqual(draft?.payload.sources, ['src'])
  assert.equal(draft?.payload.title, 'Alpha')
  // A second call for the same page is refused.
  await assert.rejects(
    service.editPage(
      {
        ...base,
        slug: 'alpha',
        baseHash: broken.baseHash!,
        edits: [{ kind: 'add_see_also', targets: ['beta'] }]
      },
      SESSION
    ),
    /already edited/
  )
})

test('edit_page rejects stale hashes, new pages, system pages and foreign sessions', async t => {
  const { service, base, findings } = await setup(t)
  const hash = (await findings()).findings.find(
    item => item.slug === 'lonely'
  )!.baseHash!
  const seeAlso = [{ kind: 'add_see_also' as const, targets: ['beta'] }]
  const edit = (slug: string, baseHash: string, session = SESSION) =>
    service.editPage({ ...base, slug, baseHash, edits: seeAlso }, session)
  await assert.rejects(edit('lonely', 'f'.repeat(64)), /changed/)
  await assert.rejects(edit('missing-page', hash), /not found/i)
  await assert.rejects(edit('index', hash), /ordinary page/)
  await assert.rejects(edit('lonely', hash, 'other-session'), /out of scope/)
  // A link target that does not exist is not guessed.
  await assert.rejects(
    service.editPage(
      {
        ...base,
        slug: 'lonely',
        baseHash: hash,
        edits: [{ kind: 'add_see_also', targets: ['invented'] }]
      },
      SESSION
    ),
    /does not exist/
  )
})

test('the lint phase has no put_page, and an ingest has no lint tools', async t => {
  const lint = await setup(t)
  await assert.rejects(
    lint.service.putPage(
      {
        ...lint.base,
        slug: 'new-page',
        title: 'New',
        type: 'concept',
        tags: [],
        sources: ['src'],
        body: 'Free text.'
      },
      SESSION
    ),
    /not available in phase linting/
  )
  const ingest = await setup(t, 'ingesting', 'ingest')
  await assert.rejects(
    ingest.service.lintFindings(ingest.base, SESSION),
    /not available in phase ingesting/
  )
  await assert.rejects(
    ingest.service.editPage(
      {
        ...ingest.base,
        slug: 'lonely',
        baseHash: 'f'.repeat(64),
        edits: [{ kind: 'add_see_also', targets: ['beta'] }]
      },
      SESSION
    ),
    /not available in phase ingesting/
  )
})
