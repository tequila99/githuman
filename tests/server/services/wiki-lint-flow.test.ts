import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import { createEventBus } from '../../../src/server/event-bus.ts'
import { WikiService } from '../../../src/server/services/wiki/wiki.service.ts'
import { WikiOperationsService } from '../../../src/server/services/wiki/wiki-operations.service.ts'
import { WikiChecksService } from '../../../src/server/services/wiki/wiki-checks.service.ts'
import { NotesService } from '../../../src/server/services/notes.service.ts'
import { AgentTemplateService } from '../../../src/server/services/agent-template.service.ts'
import type { WikiFilesRepository } from '../../../src/server/repositories/wiki-files.repo.ts'
import type { AgentSessionRegistry } from '../../../src/server/services/agent/session-registry.ts'
import type { AgentSession } from '../../../src/server/services/agent/agent-session.ts'
import type { AgentChatEvent } from '../../../src/shared/agents/types.ts'
import { sha256Hex } from '../../../src/server/utils/hash.ts'
import type { WikiLintFinding } from '../../../src/shared/wiki/types.ts'

const PRESET = { id: 'test', title: 'Test', available: true } as never
// Upper bound of every wait. A healthy run needs a few milliseconds.
const WAIT_LIMIT_MS = 5000

type Context = Awaited<ReturnType<typeof setup>>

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
  return { registry, prompts, emit }
}

function page(title: string, body: string, type = 'concept', sources = 'src') {
  return `---\ntitle: ${title}\ntype: ${type}\ntags: []\ncreated: 2026-12-01T10:00:00Z\nupdated: 2026-12-02T10:00:00Z\nsources: [${sources}]\n---\n${body}`
}

async function setup(t: TestContext) {
  const project = await mkdtemp(join(tmpdir(), 'wiki-lint-flow-'))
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
  const service = new WikiOperationsService({
    db,
    wiki,
    notes,
    registry,
    templates: new AgentTemplateService(db, () => registry.listPresets()),
    eventBus: createEventBus()
  })
  const checks = new WikiChecksService({ db, wiki })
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
  const snapshotBody = 'Snapshot text\n'
  await writeFile(
    join(dir, 'raw', 'snap.md'),
    `---\ngithuman_source:\n  noteId: n1\n  storageId: s1\n  path: a.md\n  hash: ${sha256Hex(snapshotBody)}\n  ingestedAt: 2026-12-01T10:00:00Z\n---\n${snapshotBody}`
  )
  await writeFile(
    join(dir, 'src.md'),
    page('Src', 'Source page. See [[alpha]].', 'source', 'raw/snap.md')
  )
  await writeFile(
    join(dir, 'alpha.md'),
    page('Alpha', 'Alpha links [[small-a]] and [[alhpa-typo|Typo]].')
  )
  await writeFile(
    join(dir, 'small-a.md'),
    page('Small A', 'Small A text.\n\n## Details\n\nA details.')
  )
  await writeFile(
    join(dir, 'small-b.md'),
    page('Small B', 'Small B text.\n\n## Particulars\n\nB details.')
  )
  await writeFile(
    join(dir, 'gamma.md'),
    page('Gamma', 'Gamma cites [[small-b#Particulars|the particulars]].')
  )
  await wiki.check(target.id)
  const restart = () =>
    new WikiOperationsService({
      db,
      wiki,
      notes,
      registry,
      templates: new AgentTemplateService(db, () => registry.listPresets()),
      eventBus: createEventBus()
    })
  return { db, wiki, service, checks, prompts, emit, target, dir, restart }
}

async function settled(ctx: Context, id: string, wanted: string) {
  const end = Date.now() + WAIT_LIMIT_MS
  while (Date.now() < end && (await ctx.service.get(id)).state !== wanted) {
    await sleep(10)
  }
  assert.equal((await ctx.service.get(id)).state, wanted)
}

async function begin(
  ctx: Context,
  requestId = 'lint-1',
  service: WikiOperationsService = ctx.service
) {
  const started = await service.startLint({
    requestId,
    wikiId: ctx.target.id,
    launch: { presetId: 'test' }
  })
  let sessionId: string | null = null
  const end = Date.now() + WAIT_LIMIT_MS
  while (Date.now() < end && !sessionId) {
    sessionId = (await service.get(started.id)).sessionId
    if (!sessionId) await sleep(10)
  }
  assert.ok(sessionId, 'The lint session did not start.')
  return {
    id: started.id,
    sessionId,
    base: { operationId: started.id, wikiId: ctx.target.id }
  }
}

type Run = Awaited<ReturnType<typeof begin>>

async function findings(ctx: Context, run: Run) {
  const result = (await ctx.service.lintFindings(run.base, run.sessionId)) as {
    findings: WikiLintFinding[]
  }
  return result.findings
}

function endTurn(ctx: Context, run: Run) {
  ctx.emit(run.sessionId, {
    type: 'stop',
    stopReason: 'end_turn'
  })
}

async function stageMerge(
  ctx: Context,
  run: Run,
  service: WikiOperationsService = ctx.service
) {
  const smallA = await ctx.wiki.page(ctx.target.id, 'small-a')
  const smallB = await ctx.wiki.page(ctx.target.id, 'small-b')
  return service.mergePages(
    {
      ...run.base,
      target: { slug: 'small-a', baseHash: smallA.hash },
      from: [{ slug: 'small-b', baseHash: smallB.hash }]
    },
    run.sessionId
  )
}

test('a lint edits, merges, publishes once and stores the report', async t => {
  const ctx = await setup(t)
  const run = await begin(ctx)
  assert.match(ctx.prompts[0] ?? '', /Repair the structure of the wiki/)
  const broken = (await findings(ctx, run)).find(
    item => item.code === 'broken_link' && item.slug === 'alpha'
  )
  assert.ok(broken?.baseHash)
  const range = broken.ranges[0]
  await ctx.service.editPage(
    {
      ...run.base,
      slug: 'alpha',
      baseHash: broken.baseHash,
      edits: [
        {
          kind: 'replace_link',
          start: range.start,
          end: range.end,
          expected: range.text,
          replacement: '[[gamma|Typo]]'
        }
      ]
    },
    run.sessionId
  )
  const staged = (await stageMerge(ctx, run)) as {
    rewrittenLinks: number
    pagesRewritten: string[]
  }
  assert.equal(staged.rewrittenLinks, 1)
  assert.deepEqual(staged.pagesRewritten, ['gamma'])
  // Nothing changes on disk before the commit.
  assert.match(await readFile(join(ctx.dir, 'small-b.md'), 'utf8'), /B details/)

  const receipt = (await ctx.service.commit(run.base, run.sessionId)) as {
    pagesUpdated: string[]
    pagesDeleted: string[]
  }
  assert.deepEqual(receipt.pagesDeleted, ['small-b'])
  assert.deepEqual([...receipt.pagesUpdated].sort(), [
    'alpha',
    'gamma',
    'small-a'
  ])
  await assert.rejects(readFile(join(ctx.dir, 'small-b.md'), 'utf8'), /ENOENT/)
  assert.match(
    await readFile(join(ctx.dir, 'gamma.md'), 'utf8'),
    /\[\[small-a#Particulars\|the particulars\]\]/
  )
  const mergedText = await readFile(join(ctx.dir, 'small-a.md'), 'utf8')
  assert.match(mergedText, /A details\./)
  assert.match(mergedText, /## Small B/)
  assert.match(mergedText, /B details\./)
  assert.match(mergedText, /created: 2026-12-01T10:00:00Z/)
  assert.doesNotMatch(mergedText, /updated: 2026-12-02T10:00:00Z/)
  assert.doesNotMatch(
    await readFile(join(ctx.dir, 'index.md'), 'utf8'),
    /small-b/
  )
  assert.match(await readFile(join(ctx.dir, 'log.md'), 'utf8'), /lint \| /)
  const slugs = (await ctx.wiki.pages(ctx.target.id)).pages.map(
    item => item.slug
  )
  assert.equal(slugs.includes('small-b'), false)

  await ctx.service.submitReport(
    { operationId: run.id, report: 'Two pages may contradict: see [[alpha]].' },
    run.sessionId
  )
  endTurn(ctx, run)
  await settled(ctx, run.id, 'completed')

  const report = await ctx.checks.report(ctx.target.id)
  assert.equal(report.kind, 'semantic')
  assert.equal(report.committed, true)
  assert.equal(report.stale, false)
  assert.equal(report.semanticStatus, 'complete')
  assert.match(report.semanticText ?? '', /contradict/)
  assert.ok(report.preTotal > report.postTotal)
  assert.deepEqual(report.edits.map(edit => edit.kind).sort(), [
    'link_replaced',
    'link_rewritten',
    'pages_merged'
  ])
  const post = await ctx.checks.reportFindings(ctx.target.id, 'post')
  assert.ok(!post.findings.some(item => item.code === 'broken_link'))
  // A later change marks the report stale.
  await writeFile(join(ctx.dir, 'extra.md'), page('Extra', 'More.'))
  assert.equal((await ctx.checks.report(ctx.target.id)).stale, true)
})

test('a lint without edits completes and reports no model part', async t => {
  const ctx = await setup(t)
  const run = await begin(ctx)
  endTurn(ctx, run)
  await settled(ctx, run.id, 'completed')
  const report = await ctx.checks.report(ctx.target.id)
  assert.equal(report.committed, false)
  assert.equal(report.semanticStatus, 'incomplete')
  assert.equal(report.preTotal, report.postTotal)
  assert.deepEqual(report.edits, [])
  // The wiki stays as it was: no log line for the lint.
  assert.doesNotMatch(
    await readFile(join(ctx.dir, 'log.md'), 'utf8'),
    /lint \| /
  )
})

test('staged edits that are never committed fail the lint and keep the old report', async t => {
  const ctx = await setup(t)
  await ctx.checks.start(ctx.target.id, 'structure-first')
  let first = null
  const end = Date.now() + WAIT_LIMIT_MS
  while (Date.now() < end && !first) {
    first = await ctx.checks.report(ctx.target.id).catch(() => null)
    if (!first) await sleep(10)
  }
  assert.equal(first?.kind, 'structure')
  const run = await begin(ctx, 'lint-fail')
  const alpha = await ctx.wiki.page(ctx.target.id, 'alpha')
  await ctx.service.editPage(
    {
      ...run.base,
      slug: 'alpha',
      baseHash: alpha.hash,
      edits: [{ kind: 'add_see_also', targets: ['gamma'] }]
    },
    run.sessionId
  )
  endTurn(ctx, run)
  ctx.emit(run.sessionId, { type: 'status', status: 'ready' })
  assert.match(ctx.prompts.at(-1) ?? '', /Call wiki\.commit/)
  endTurn(ctx, run)
  await settled(ctx, run.id, 'failed')
  assert.match((await ctx.service.get(run.id)).error ?? '', /before commit/)
  assert.doesNotMatch(
    await readFile(join(ctx.dir, 'alpha.md'), 'utf8'),
    /See Also/
  )
  const after = await ctx.checks.report(ctx.target.id)
  assert.equal(after.operationId, first?.operationId)
  assert.equal(after.kind, 'structure')
})

test('a merge refuses non-candidates, source pages and a second merge', async t => {
  const ctx = await setup(t)
  const run = await begin(ctx)
  const smallA = await ctx.wiki.page(ctx.target.id, 'small-a')
  const smallB = await ctx.wiki.page(ctx.target.id, 'small-b')
  const src = await ctx.wiki.page(ctx.target.id, 'src')
  const merge = (
    target: { slug: string; baseHash: string },
    from: { slug: string; baseHash: string }
  ) =>
    ctx.service.mergePages({ ...run.base, target, from: [from] }, run.sessionId)
  const a = { slug: 'small-a', baseHash: smallA.hash }
  const b = { slug: 'small-b', baseHash: smallB.hash }
  // A source page is no candidate, and a source page cannot be a target.
  await assert.rejects(
    merge(a, { slug: 'src', baseHash: src.hash }),
    /not a merge candidate/
  )
  await assert.rejects(
    merge({ slug: 'src', baseHash: src.hash }, b),
    /source|another type/
  )
  await assert.rejects(merge({ ...a, baseHash: 'f'.repeat(64) }, b), /changed/)
  await merge(a, b)
  await assert.rejects(merge(a, b), /already stages a merge/)
  // A page of the merge cannot be edited any more.
  await assert.rejects(
    ctx.service.editPage(
      {
        ...run.base,
        slug: 'small-a',
        baseHash: smallA.hash,
        edits: [{ kind: 'add_see_also', targets: ['gamma'] }]
      },
      run.sessionId
    ),
    /already edited/
  )
})

for (const crashAt of ['write', 'delete'] as const) {
  test(`a crash after the first ${crashAt} recovers the same package`, async t => {
    const ctx = await setup(t)
    const run = await begin(ctx)
    await stageMerge(ctx, run)
    const files = (ctx.wiki as unknown as { files: WikiFilesRepository }).files
    const writeAtomic = files.writeAtomic.bind(files)
    let writes = 0
    t.mock.method(
      files,
      'writeAtomic',
      async (...args: Parameters<WikiFilesRepository['writeAtomic']>) => {
        // The first file lands, then the process "dies".
        if (crashAt === 'write' && writes++ >= 1) {
          throw new Error('simulated crash')
        }
        return writeAtomic(...args)
      }
    )
    const removeFile = files.removeFile.bind(files)
    t.mock.method(
      files,
      'removeFile',
      async (...args: Parameters<WikiFilesRepository['removeFile']>) => {
        await removeFile(...args)
        if (crashAt === 'delete') {
          throw new Error('simulated crash after deletion')
        }
      }
    )
    await assert.rejects(ctx.service.commit(run.base, run.sessionId))
    // A real crash never reaches blockWiki, so the catalog stays active.
    ctx.db
      .prepare("UPDATE wiki_catalog SET state='active' WHERE id=?")
      .run(ctx.target.id)
    const root = (ctx.wiki as unknown as { root: string }).root
    const restarted = new WikiService({
      db: ctx.db,
      root,
      eventBus: createEventBus()
    })
    t.after(() => restarted.close())
    await ctx.wiki.close()
    await restarted.start()
    await assert.rejects(
      readFile(join(ctx.dir, 'small-b.md'), 'utf8'),
      /ENOENT/
    )
    assert.match(
      await readFile(join(ctx.dir, 'small-a.md'), 'utf8'),
      /B details\./
    )
    const slugs = (await restarted.pages(ctx.target.id)).pages.map(
      item => item.slug
    )
    assert.equal(slugs.includes('small-b'), false)
    assert.match(
      await readFile(join(ctx.dir, 'gamma.md'), 'utf8'),
      /small-a#Particulars/
    )
  })
}

test('a restart ends an unpublished lint and keeps a published package', async t => {
  const ctx = await setup(t)
  const lost = await begin(ctx, 'lint-lost')
  ctx.service.close()
  const afterFirst = ctx.restart()
  await afterFirst.recoverLint()
  const interrupted = await afterFirst.get(lost.id)
  assert.equal(interrupted.state, 'interrupted')
  assert.match(interrupted.error ?? '', /restarted during the lint/)
  await assert.rejects(ctx.checks.report(ctx.target.id), /No lint report/)

  const run = await begin(ctx, 'lint-kept', afterFirst)
  await stageMerge(ctx, run, afterFirst)
  await afterFirst.commit(run.base, run.sessionId)
  // The server stops after the publish and before the model finishes.
  afterFirst.close()
  const afterSecond = ctx.restart()
  await afterSecond.recoverLint()
  const done = await afterSecond.get(run.id)
  assert.equal(done.state, 'completed')
  const report = await ctx.checks.report(ctx.target.id)
  assert.equal(report.operationId, run.id)
  assert.equal(report.committed, true)
  assert.equal(report.semanticStatus, 'incomplete')
  assert.deepEqual(report.edits.map(edit => edit.kind).sort(), [
    'link_rewritten',
    'pages_merged'
  ])
})

test('an outside edit between staging and commit is never overwritten', async t => {
  const ctx = await setup(t)
  const run = await begin(ctx)
  await stageMerge(ctx, run)
  const outside = page('Small A', 'Edited by hand.')
  await writeFile(join(ctx.dir, 'small-a.md'), outside)
  await assert.rejects(ctx.service.commit(run.base, run.sessionId), /changed/)
  assert.equal(await readFile(join(ctx.dir, 'small-a.md'), 'utf8'), outside)
  assert.match(await readFile(join(ctx.dir, 'small-b.md'), 'utf8'), /B details/)
})

test('a structure check waits for the lint and other wikis remain available', async t => {
  const ctx = await setup(t)
  const run = await begin(ctx)
  const pending = await ctx.checks.start(ctx.target.id, 'queued-check')
  await sleep(20)
  assert.equal(ctx.checks.get(ctx.target.id, pending.id).state, 'queued')
  const other = await ctx.wiki.create(
    { requestId: 'other', name: 'Other', language: 'en' },
    'user'
  )
  const independent = await ctx.checks.start(other.id, 'independent-check')
  const end = Date.now() + WAIT_LIMIT_MS
  while (
    Date.now() < end &&
    ctx.checks.get(other.id, independent.id).state !== 'completed'
  ) {
    await sleep(10)
  }
  assert.equal(ctx.checks.get(other.id, independent.id).state, 'completed')
  assert.equal(ctx.checks.get(ctx.target.id, pending.id).state, 'queued')
  assert.equal(ctx.prompts.length, 1)
  endTurn(ctx, run)
  await settled(ctx, run.id, 'completed')
  while (
    Date.now() < end &&
    ctx.checks.get(ctx.target.id, pending.id).state !== 'completed'
  ) {
    await sleep(10)
  }
  assert.equal(ctx.checks.get(ctx.target.id, pending.id).state, 'completed')
  assert.equal(ctx.prompts.length, 1)
})

test('completion and the last lint report roll back together on a database failure', async t => {
  const ctx = await setup(t)
  const run = await begin(ctx)
  await stageMerge(ctx, run)
  await ctx.service.commit(run.base, run.sessionId)
  const before = await ctx.checks.report(ctx.target.id)
  ctx.db
    .exec(`CREATE TRIGGER reject_lint_completion BEFORE UPDATE ON wiki_lint_reports
    WHEN EXISTS (SELECT 1 FROM wiki_operations WHERE id=NEW.operation_id AND state='completed')
    BEGIN SELECT RAISE(ABORT, 'report unavailable'); END`)
  const coordinator = ctx.service as unknown as {
    finish(id: string, state: 'completed'): void
  }
  assert.throws(
    () => coordinator.finish(run.id, 'completed'),
    /report unavailable/
  )
  assert.equal((await ctx.service.get(run.id)).state, 'running')
  assert.deepEqual(await ctx.checks.report(ctx.target.id), before)
  ctx.db.exec('DROP TRIGGER reject_lint_completion')
  endTurn(ctx, run)
  await settled(ctx, run.id, 'completed')
  assert.equal((await ctx.checks.report(ctx.target.id)).operationId, run.id)
})

test('closing the coordinator does not start a waiting librarian', async t => {
  const ctx = await setup(t)
  await begin(ctx)
  const other = await ctx.wiki.create(
    { requestId: 'blocked', name: 'Blocked', language: 'en' },
    'user'
  )
  let release!: () => void
  const held = ctx.wiki.scheduleOperation(
    other.id,
    () =>
      new Promise<void>(resolve => {
        release = resolve
      })
  )
  const waiting = await ctx.service.startLint({
    requestId: 'lint-waiting',
    wikiId: other.id,
    launch: { presetId: 'test' }
  })
  ctx.service.close()
  release()
  await held
  await sleep(20)
  assert.equal(ctx.prompts.length, 1)
  assert.equal((await ctx.service.get(waiting.id)).sessionId, null)
})
