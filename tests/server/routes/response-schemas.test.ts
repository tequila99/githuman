import { AgentTemplateService } from '../../../src/server/services/agent-template.service.ts'
import { ArtifactStorageService } from '../../../src/server/services/artifact-storage.service.ts'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTempGitRepo } from '../helpers/git-fixture.ts'
import { createEventBus } from '../../../src/server/event-bus.ts'
import { buildApp } from '../../../src/server/app.ts'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import {
  getBranchDiff,
  getCommitsDiff,
  getDiffSummaries,
  getFileDiff
} from '../../../src/server/services/diff.service.ts'
import {
  getFileAtRef,
  getFilesAtRef,
  getRepositoryInfo
} from '../../../src/server/services/git.service.ts'
import { runCheck, runCheckOperation } from '../helpers/wiki-check.ts'
import {
  findReviewById,
  listReviews
} from '../../../src/server/repositories/review.repo.ts'
import { listCommentsByReview } from '../../../src/server/repositories/comment.repo.ts'
import {
  exportAsJson,
  exportAsMarkdown
} from '../../../src/server/services/export.service.ts'
import { getAppVersion } from '../../../src/server/app-version.ts'
import { toReviewSummary } from '../../../src/shared/reviews/summary.ts'
import type { Comment } from '../../../src/shared/comments/types.ts'
import type { Review } from '../../../src/shared/reviews/types.ts'

/** A small ACP agent that starts, answers and offers settings. */
const FAKE_AGENT = join(import.meta.dirname, '../fixtures/fake-acp-agent.ts')

// Fastify writes a response through its schema and drops fields that the
// schema does not have. Each test compares a whole body with the value that
// the service gives, so a field missing from a schema fails here (#55).

/** The value as JSON gives it: no undefined fields. */
function json(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value))
}

/** A repository with every kind of file change on both sides and in commits. */
async function setup(t: TestContext) {
  const fixture = await createTempGitRepo()
  t.after(fixture.cleanup)
  const { dir, git } = fixture
  writeFileSync(join(dir, 'mod.txt'), 'one\ntwo\nthree\n')
  writeFileSync(join(dir, 'gone.txt'), 'bye\n')
  writeFileSync(join(dir, 'old-name.txt'), 'same\ncontent\nhere\n')
  writeFileSync(join(dir, 'bin.dat'), Buffer.from([0, 1, 2, 3]))
  // A change far from the top gives a hunk a preamble.
  const longLines = Array.from({ length: 12 }, (_, i) => `l${i + 1}`)
  writeFileSync(join(dir, 'long.txt'), `${longLines.join('\n')}\n`)
  await git.add('.')
  await git.commit('base')
  const base = (await git.revparse(['HEAD'])).trim()
  await git.checkoutLocalBranch('feature')
  writeFileSync(join(dir, 'mod.txt'), 'one\nTWO\nthree\nfour\n')
  rmSync(join(dir, 'gone.txt'))
  await git.mv('old-name.txt', 'new-name.txt')
  writeFileSync(join(dir, 'bin.dat'), Buffer.from([0, 9, 9, 9, 9]))
  longLines[9] = 'L10'
  writeFileSync(join(dir, 'long.txt'), `${longLines.join('\n')}\n`)
  await git.add('.')
  await git.commit('feature')
  const head = (await git.revparse(['HEAD'])).trim()
  // Staged: a modified and an added file. Unstaged: an edit and an untracked file.
  writeFileSync(join(dir, 'mod.txt'), 'one\nTWO\nfour\n')
  writeFileSync(join(dir, 'added.txt'), 'a\nb\n')
  await git.add(['mod.txt', 'added.txt'])
  writeFileSync(join(dir, 'mod.txt'), 'zero\none\nTWO\nfour\n')
  writeFileSync(join(dir, 'untracked.txt'), 'u\n')

  const db = createTestDatabase()
  const app = buildApp({ repositoryPath: dir, db })
  t.after(() => app.close())
  return { dir, git, db, app, base, head }
}

test('diff routes return whole files and summaries', async t => {
  const { dir, app, base, head } = await setup(t)

  for (const source of ['staged', 'unstaged'] as const) {
    const files = await app.inject(`/api/diff/${source}/files`)
    assert.equal(files.statusCode, 200)
    const summaries = await getDiffSummaries(dir, source)
    assert.ok(summaries.length > 0)
    assert.deepEqual(files.json(), json(summaries))

    for (const summary of summaries) {
      const query = new URLSearchParams({
        path: summary.newPath,
        oldPath: summary.oldPath,
        status: summary.status
      })
      const file = await app.inject(`/api/diff/${source}/file?${query}`)
      assert.equal(file.statusCode, 200)
      assert.deepEqual(
        file.json(),
        json(
          await getFileDiff(dir, source, {
            oldPath: summary.oldPath,
            newPath: summary.newPath,
            status: summary.status
          })
        )
      )
    }
  }

  const commits = await getCommitsDiff(dir, base, head)
  assert.deepEqual(
    new Set(commits.map(file => file.status)),
    new Set(['modified', 'deleted', 'renamed']),
    'the fixture covers each status with hunks'
  )
  assert.ok(commits.some(file => file.isBinary))
  const lines = commits.flatMap(f => f.hunks.flatMap(h => h.lines))
  assert.ok(lines.some(line => line.oldLineNumber === null))
  assert.ok(lines.some(line => line.newLineNumber === null))
  assert.ok(
    commits.some(file => file.hunks.some(hunk => hunk.preamble !== undefined)),
    'the fixture has a hunk with a preamble, so the response must keep that field'
  )
  const commitsResponse = await app.inject(
    `/api/diff/commits?from=${base}&to=${head}`
  )
  assert.deepEqual(commitsResponse.json(), json(commits))

  const branch = await app.inject(`/api/diff/branch?base=${base}`)
  assert.deepEqual(branch.json(), json(await getBranchDiff(dir, base)))
})

test('git routes return whole bodies', async t => {
  const { dir, git, app } = await setup(t)

  const noRemote = await app.inject('/api/git/info')
  assert.equal(noRemote.json().remote, null)
  assert.deepEqual(noRemote.json(), json(await getRepositoryInfo(dir)))
  await git.addRemote('origin', 'https://example.com/repo.git')
  const withRemote = await app.inject('/api/git/info')
  assert.equal(withRemote.json().remote, 'https://example.com/repo.git')
  assert.deepEqual(withRemote.json(), json(await getRepositoryInfo(dir)))

  const tree = await app.inject('/api/git/tree/HEAD')
  assert.deepEqual(tree.json(), {
    ref: 'HEAD',
    files: await getFilesAtRef(dir, 'HEAD'),
    truncated: false
  })

  for (const path of ['mod.txt', 'bin.dat']) {
    const file = await app.inject(`/api/git/file/${path}?ref=HEAD`)
    const { content, isBinary } = await getFileAtRef(dir, 'HEAD', path)
    const lines = isBinary ? [] : content.split('\n')
    assert.deepEqual(file.json(), {
      path,
      ref: 'HEAD',
      content,
      lines,
      lineCount: lines.length,
      isBinary
    })
  }

  for (const action of ['stage', 'unstage']) {
    const response = await app.inject({
      method: 'POST',
      url: `/api/git/${action}`,
      payload: { paths: ['untracked.txt'] }
    })
    assert.deepEqual(response.json(), { ok: true })
  }
  const discarded = await app.inject({
    method: 'POST',
    url: '/api/git/discard',
    payload: { paths: ['mod.txt'] }
  })
  assert.deepEqual(discarded.json(), { ok: true })
})

test('review, comment and export routes return whole bodies', async t => {
  const { dir, db, app, base, head } = await setup(t)

  const created = await app.inject({
    method: 'POST',
    url: '/api/reviews',
    payload: { sourceType: 'commits', baseRef: base, sourceRef: head }
  })
  assert.equal(created.statusCode, 201)
  const review = created.json<Review>()
  assert.notEqual(review.baseRef, null)
  assert.deepEqual(review, json(findReviewById(db, review.id)))
  const local = (
    await app.inject({ method: 'POST', url: '/api/reviews', payload: {} })
  ).json<Review>()
  assert.equal(local.baseRef, null)
  assert.equal(local.sourceRef, null)

  const list = await app.inject('/api/reviews')
  assert.deepEqual(list.json(), json(listReviews(db, { branch: 'feature' })))
  assert.equal(list.json().length, 2)
  const one = await app.inject(`/api/reviews/${review.id}`)
  assert.deepEqual(one.json(), json(findReviewById(db, review.id)))

  const fileComment = await app.inject({
    method: 'POST',
    url: `/api/reviews/${review.id}/comments`,
    payload: { filePath: 'mod.txt', content: 'file note', lineNumber: null }
  })
  assert.equal(fileComment.statusCode, 201)
  const lineComment = await app.inject({
    method: 'POST',
    url: `/api/reviews/${review.id}/comments`,
    payload: {
      filePath: 'mod.txt',
      lineNumber: 2,
      lineNumberEnd: 3,
      lineType: 'added',
      content: 'line note',
      suggestion: 'TWO\n'
    }
  })
  const lineId = lineComment.json<Comment>().id
  const resolved = await app.inject({
    method: 'PATCH',
    url: `/api/comments/${lineId}/resolve`
  })
  assert.equal(resolved.json().resolved, true)
  const comments = listCommentsByReview(db, review.id)
  assert.ok(comments.some(comment => comment.lineType === null))
  assert.ok(comments.some(comment => comment.suggestion !== null))
  assert.deepEqual(resolved.json(), json(comments.find(c => c.id === lineId)))
  const listed = await app.inject(`/api/reviews/${review.id}/comments`)
  assert.deepEqual(listed.json(), json(comments))
  const edited = await app.inject({
    method: 'PATCH',
    url: `/api/comments/${lineId}`,
    payload: { content: 'changed' }
  })
  assert.deepEqual(
    edited.json(),
    json(listCommentsByReview(db, review.id).find(c => c.id === lineId))
  )
  const unresolved = await app.inject({
    method: 'PATCH',
    url: `/api/comments/${lineId}/unresolve`
  })
  assert.equal(unresolved.json().resolved, false)
  assert.deepEqual(
    unresolved.json(),
    json(listCommentsByReview(db, review.id).find(c => c.id === lineId))
  )

  const exported = await app.inject(
    `/api/reviews/${review.id}/export?format=json`
  )
  assert.match(exported.headers['content-type'] ?? '', /application\/json/)
  assert.deepEqual(exported.json(), json(exportAsJson(db, review.id)))
  const markdown = await app.inject(
    `/api/reviews/${review.id}/export?format=markdown`
  )
  assert.match(markdown.headers['content-type'] ?? '', /text\/markdown/)
  assert.equal(markdown.body, await exportAsMarkdown(db, review.id, dir))

  const patched = await app.inject({
    method: 'PATCH',
    url: `/api/reviews/${review.id}`,
    payload: { status: 'approved' }
  })
  assert.equal(patched.json().status, 'approved')
  assert.deepEqual(
    patched.json(),
    json(toReviewSummary(findReviewById(db, review.id)!))
  )
})

test('app routes return whole bodies', async t => {
  const { app } = await setup(t)
  assert.deepEqual((await app.inject('/health')).json(), { status: 'ok' })
  assert.deepEqual((await app.inject('/api/app-info')).json(), {
    version: getAppVersion(),
    terminal: { available: false, mode: null },
    repository: { available: true, reason: null }
  })
})

test('errors keep code, error, message and statusCode', async t => {
  const { app } = await setup(t)
  const cases = [
    { url: '/api/reviews/missing', status: 404, code: 'GHT_HTTP_NOT_FOUND' },
    {
      url: '/api/diff/branch?base=-x',
      status: 400,
      code: 'GHT_HTTP_BAD_REQUEST'
    },
    { url: '/api/diff/branch', status: 400, code: 'FST_ERR_VALIDATION' },
    {
      url: '/api/diff/unstaged/file?path=../x&status=added',
      status: 400,
      code: 'GHT_HTTP_BAD_REQUEST'
    }
  ]
  for (const { url, status, code } of cases) {
    const response = await app.inject(url)
    assert.equal(response.statusCode, status, url)
    const body = response.json()
    assert.deepEqual(Object.keys(body).sort(), [
      'code',
      'error',
      'message',
      'statusCode'
    ])
    assert.equal(body.code, code, url)
    assert.equal(body.statusCode, status, url)
  }
})

test('agent routes return whole bodies', async t => {
  const fixture = await createTempGitRepo()
  t.after(fixture.cleanup)
  writeFileSync(join(fixture.dir, 'a.txt'), 'a\n')
  const app = buildApp({
    repositoryPath: fixture.dir,
    agentPresets: [
      {
        id: 'fake',
        title: 'Fake',
        command: process.execPath,
        args: [FAKE_AGENT],
        autoApprovesEdits: false
      },
      {
        id: 'broken',
        title: 'Broken',
        command: join(fixture.dir, 'no-such-agent'),
        args: [],
        autoApprovesEdits: true
      }
    ]
  })
  t.after(() => app.close())

  assert.deepEqual((await app.inject('/api/agent/presets')).json(), [
    { id: 'fake', title: 'Fake', available: true, autoApprovesEdits: false },
    { id: 'broken', title: 'Broken', available: false, autoApprovesEdits: true }
  ])

  /** Starts a session and waits until it leaves `starting`. */
  async function start(payload: object) {
    const created = await app.inject({
      method: 'POST',
      url: '/api/agent/sessions',
      payload
    })
    assert.equal(created.statusCode, 201)
    let info = created.json()
    const deadline = Date.now() + 10_000
    while (info.status === 'starting') {
      assert.ok(Date.now() < deadline, 'the session did not start')
      await new Promise(resolve => setTimeout(resolve, 20))
      info = (await app.inject(`/api/agent/sessions/${info.id}`)).json()
    }
    return info
  }

  const review = (
    await app.inject({ method: 'POST', url: '/api/reviews', payload: {} })
  ).json<Review>()
  const ready = await start({ presetId: 'fake', name: 'Ready' })
  assert.deepEqual(ready, {
    id: ready.id,
    presetId: 'fake',
    name: 'Ready',
    status: 'ready',
    reviewId: null,
    autoApprove: false,
    error: null,
    taskIds: [],
    reserved: false,
    hasInitialContext: false
  })
  const broken = await start({
    presetId: 'broken',
    name: 'Broken',
    reviewId: review.id
  })
  assert.deepEqual(broken, {
    id: broken.id,
    presetId: 'broken',
    name: 'Broken',
    status: 'closed',
    reviewId: review.id,
    autoApprove: false,
    error: broken.error,
    taskIds: [],
    reserved: false,
    hasInitialContext: false
  })
  assert.equal(typeof broken.error, 'string')
  assert.deepEqual((await app.inject('/api/agent/sessions')).json(), [
    ready,
    broken
  ])

  const renamed = await app.inject({
    method: 'PATCH',
    url: `/api/agent/sessions/${ready.id}`,
    payload: { name: 'Broken' }
  })
  assert.equal(renamed.statusCode, 200)
  // The name of the other session is taken, so it gets a suffix.
  assert.deepEqual(renamed.json(), { ...ready, name: 'Broken (1)' })
  ready.name = 'Broken (1)'

  const files = await app.inject('/api/agent/files?q=a')
  assert.deepEqual(files.json(), { paths: ['a.txt'] })

  // 202 keeps an empty body, as before the response schema.
  const prompted = await app.inject({
    method: 'POST',
    url: `/api/agent/sessions/${ready.id}/prompt`,
    payload: { text: 'hello' }
  })
  assert.equal(prompted.statusCode, 202)
  assert.equal(prompted.body, '')
})

test('a config value that is not a string or a boolean gives GHT_AGENT_CONFIG', async t => {
  const fixture = await createTempGitRepo()
  t.after(fixture.cleanup)
  const app = buildApp({
    repositoryPath: fixture.dir,
    agentPresets: [
      {
        id: 'fake',
        title: 'Fake',
        command: process.execPath,
        args: [FAKE_AGENT],
        autoApprovesEdits: false
      }
    ]
  })
  t.after(() => app.close())
  let info = (
    await app.inject({
      method: 'POST',
      url: '/api/agent/sessions',
      payload: { presetId: 'fake' }
    })
  ).json()
  const deadline = Date.now() + 10_000
  while (info.status === 'starting') {
    assert.ok(Date.now() < deadline, 'the session did not start')
    await new Promise(resolve => setTimeout(resolve, 20))
    info = (await app.inject(`/api/agent/sessions/${info.id}`)).json()
  }

  const url = `/api/agent/sessions/${info.id}/config`
  for (const value of [1, null, { on: true }]) {
    const response = await app.inject({
      method: 'POST',
      url,
      payload: { configId: 'turbo', value }
    })
    assert.equal(response.statusCode, 400, JSON.stringify(value))
    assert.equal(response.json().code, 'GHT_AGENT_CONFIG')
  }
})

test('the agent guard and server errors keep the error body', async t => {
  const notRepo = mkdtempSync(join(tmpdir(), 'githuman-not-repo-'))
  t.after(() => rmSync(notRepo, { recursive: true, force: true }))
  const app = buildApp({ repositoryPath: notRepo, agentPresets: [] })
  t.after(() => app.close())

  const forbidden = await app.inject({
    url: '/api/agent/presets',
    headers: { host: 'hostile.example' }
  })
  assert.equal(forbidden.statusCode, 403)
  assert.deepEqual(Object.keys(forbidden.json()).sort(), [
    'code',
    'error',
    'message',
    'statusCode'
  ])

  const failed = await app.inject('/api/git/info')
  assert.equal(failed.statusCode, 500)
  const body = failed.json()
  assert.equal(body.statusCode, 500)
  assert.equal(body.error, 'Internal Server Error')
  assert.equal(typeof body.message, 'string')
})

test('device routes write every field of their schemas', async t => {
  const db = createTestDatabase()
  const app = buildApp({ db, allowedHosts: ['192.168.1.10'] })
  t.after(() => app.close())
  const lan = {
    remoteAddress: '192.168.1.5',
    headers: { host: '192.168.1.10:3847' }
  }
  const created = await app.inject({
    method: 'POST',
    url: '/api/devices/requests',
    ...lan,
    payload: { name: 'Phone' }
  })
  const [listed] = (await app.inject('/api/devices')).json()
  const { code, remainingMs } = created.json().pairing
  assert.ok(remainingMs > 0)
  assert.match(code, /^\d{6}$/)
  assert.deepEqual(created.json(), {
    status: 'pending',
    pairing: { code, expiresAt: listed.expiresAt, remainingMs }
  })
  assert.deepEqual(
    json(listed),
    json({
      id: listed.id,
      name: 'Phone',
      state: 'pending',
      host: '192.168.1.10:3847',
      address: '192.168.1.5',
      createdAt: listed.createdAt,
      expiresAt: listed.expiresAt,
      lastSeenAt: listed.createdAt
    })
  )
  const approved = await app.inject({
    method: 'POST',
    url: `/api/devices/${listed.id}/approve`,
    payload: { code }
  })
  const [trusted] = (await app.inject('/api/devices')).json()
  assert.deepEqual(approved.json(), trusted)
  assert.equal(trusted.state, 'trusted')
})

function setupArtifacts(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ght-artifact-response-')),
    db = createTestDatabase()
  const storage = new ArtifactStorageService({
    db,
    repositoryPath: root,
    prefix: 'ght-'
  })
  const app = buildApp({ db, repositoryPath: root, artifacts: storage })
  t.after(async () => {
    await app.close()
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  return { app, storage }
}

test('journal routes preserve complete responses with and without usage', async t => {
  const { app, storage } = setupArtifacts(t)
  const { journal, storeId } = storage
  const task = storage.tasks.create(
    'usage-task',
    { title: 'Usage', state: 'open' },
    { kind: 'user', id: 'local' }
  )
  const sessionId = 'usage-session'
  const turn = { sessionId, assignmentVersion: 1, taskIds: [task.id] }
  const tokens = {
    totalTokens: 60,
    inputTokens: 20,
    outputTokens: 10,
    thoughtTokens: 4,
    cachedReadTokens: 25,
    cachedWriteTokens: 5
  }
  journal.recordTurn({ ...turn, turnId: 'legacy' }, 'finished')
  journal.recordTurn({ ...turn, turnId: 'current' }, 'cancelled', undefined, {
    tokens,
    byModel: [{ model: 'm1', tokens }],
    cost: { amount: 0.05, sessionTotal: 0.35, currency: 'USD' },
    context: { used: 1500, size: 200000 }
  })
  for (const [url, expected] of [
    [
      `/api/tasks/${task.id}/journal?storeId=${storeId}`,
      journal.list(task.id, { storeId })
    ],
    [
      `/api/task-journal?taskId=${task.id}`,
      journal.search({ taskId: task.id })
    ],
    [
      `/api/session-journal?storeId=${storeId}&sessionId=${sessionId}`,
      journal.session({ storeId, sessionId })
    ]
  ] as const) {
    const response = await app.inject(url)
    assert.equal(response.statusCode, 200, response.body)
    assert.deepEqual(response.json(), json(expected))
    assert.ok(response.json().items[0].usage)
    assert.equal('usage' in response.json().items[1], false)
  }
})

test('artifact search diagnostics serialize the complete service response', async t => {
  const { app, storage } = setupArtifacts(t)
  const artifact = storage.create(
    {
      requestId: 'diagnostic',
      body: 'needle',
      metadata: { title: 'Diagnostic', tags: [] }
    },
    { kind: 'user', id: 'local' }
  )
  writeFileSync(join(storage.files.root, `ght-${artifact.id}.md`), 'corrupt')
  storage.search.search({ query: 'needle', filters: { statuses: ['draft'] } })
  const response = await app.inject('/api/artifacts/search/diagnostics')
  assert.equal(response.statusCode, 200, response.body)
  assert.deepEqual(response.json(), json(storage.search.diagnostics()))
  assert.equal(response.json().suppressed[0].id, artifact.id)
})

test('template response schemas preserve the complete nullable-level body', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'githuman-template-response-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const db = createTestDatabase()
  const app = buildApp({
    repositoryPath: dir,
    db,
    agentPresets: [
      {
        id: 'fake',
        title: 'Fake',
        command: process.execPath,
        args: [FAKE_AGENT],
        autoApprovesEdits: false
      }
    ]
  })
  t.after(() => app.close())
  const service = new AgentTemplateService(db, () => [
    { id: 'fake', title: 'Fake', available: true, autoApprovesEdits: false }
  ])
  const response = await app.inject({
    method: 'POST',
    url: '/api/agent/templates',
    payload: {
      name: 'No level',
      presetId: 'fake',
      modelId: 'm1',
      level: null,
      roles: ['DEFAULT_VALIDATOR']
    }
  })
  assert.equal(response.statusCode, 201)
  const template = service.list()[0]
  assert.equal(template.level, null)
  assert.deepEqual(response.json(), json(template))
  assert.deepEqual(
    (await app.inject('/api/agent/templates')).json(),
    json([template])
  )
  const update = await app.inject({
    method: 'PUT',
    url: `/api/agent/templates/${template.id}`,
    payload: {
      name: 'Renamed',
      presetId: 'fake',
      modelId: 'm1',
      level: null,
      expectedRevision: 1
    }
  })
  assert.equal(update.statusCode, 200)
  assert.deepEqual(update.json(), json(service.get(template.id)))
})

test('wiki routes write every field of their schemas', async t => {
  const project = mkdtempSync(join(tmpdir(), 'wiki-schemas-'))
  t.after(() => rmSync(project, { recursive: true, force: true }))
  const db = createTestDatabase()
  const app = buildApp({ projectPath: project, db })
  const created = await app.inject({
    method: 'POST',
    url: '/api/wiki',
    payload: { requestId: 'r', name: 'Schema', language: 'en' }
  })
  const wiki = created.json<{ id: string; dirSlug: string }>()
  const dir = join(project, '.githuman', 'wiki', wiki.dirSlug)
  writeFileSync(
    join(dir, 'raw', 'snap.md'),
    '---\ngithuman_source:\n  noteId: n\n  storageId: s\n  path: p.md\n  hash: h\n  ingestedAt: 2026-12-01T00:00:00Z\n---\nbody'
  )
  writeFileSync(
    join(dir, 'src.md'),
    '---\ntitle: Src\ntype: source\ntags: [a]\ncreated: 2026-12-01T00:00:00Z\nupdated: 2026-12-01T00:00:00Z\nsources: [raw/snap.md]\n---\nText [[nope]]'
  )
  for (const [slug, type, target] of [
    ['entity', 'entity', 'concept'],
    ['concept', 'concept', 'entity']
  ]) {
    writeFileSync(
      join(dir, `${slug}.md`),
      `---\ntitle: ${slug}\ntype: ${type}\ntags: []\ncreated: 2026-12-01T00:00:00Z\nupdated: 2026-12-01T00:00:00Z\nsources: []\n---\n# ${slug}\n[[${target}]]`
    )
  }
  await runCheck(app, wiki.id)
  const urls = [
    '/api/wiki',
    `/api/wiki/${wiki.id}`,
    `/api/wiki/${wiki.id}/pages`,
    `/api/wiki/${wiki.id}/graph`,
    `/api/wiki/${wiki.id}/pages/src`,
    `/api/wiki/${wiki.id}/raw/snap.md`,
    '/api/wiki/search?q=text'
  ]
  const bodies = await Promise.all(
    urls.map(async url => (await app.inject(url)).json())
  )
  const operation = await runCheckOperation(app, wiki.id)
  const check = operation.check
  assert.ok(check)
  await app.close()
  const { WikiService } =
    await import('../../../src/server/services/wiki/wiki.service.ts')
  const service = new WikiService({
    db,
    root: join(project, '.githuman', 'wiki'),
    eventBus: createEventBus()
  })
  t.after(() => service.close())
  const expected = [
    await service.list(),
    await service.get(wiki.id),
    await service.pages(wiki.id),
    await service.graph(wiki.id),
    await service.page(wiki.id, 'src'),
    await service.snapshot(wiki.id, 'snap.md'),
    await service.search('text', null)
  ]
  assert.ok((await service.graph(wiki.id)).links.length >= 2)
  assert.deepEqual(bodies, json(expected))
  assert.deepEqual(
    check,
    json({ ...(await service.check(wiki.id)), checkedAt: check.checkedAt })
  )
})

test('the limits route returns every field and announces a new answer', async t => {
  const fixture = await createTempGitRepo()
  t.after(fixture.cleanup)
  const eventBus = createEventBus()
  const events: string[] = []
  eventBus.subscribe(event => events.push(event.type))
  const windows = [
    {
      id: 'codex:primary',
      kind: 'other' as const,
      label: 'Spark',
      durationMinutes: 90,
      usedPercent: 12.5,
      resetsAt: '2027-01-01T00:00:00.000Z',
      resetsText: null
    },
    {
      id: 'Current session',
      kind: 'session' as const,
      label: null,
      durationMinutes: null,
      usedPercent: 1,
      resetsAt: null,
      resetsText: 'soon'
    }
  ]
  const app = buildApp({
    repositoryPath: fixture.dir,
    eventBus,
    agentPresets: [
      {
        id: 'fake',
        title: 'Fake',
        command: process.execPath,
        args: [FAKE_AGENT],
        autoApprovesEdits: false
      }
    ],
    agentLimitProbes: { fake: async () => ({ reached: true, windows }) }
  })
  t.after(() => app.close())
  const limits = async () => (await app.inject('/api/agent/limits')).json()
  assert.deepEqual(await limits(), [])
  await app.inject({
    method: 'POST',
    url: '/api/agent/sessions',
    payload: { presetId: 'fake' }
  })
  const [{ checkedAt, ...body }] = await limits()
  assert.match(checkedAt, /Z$/)
  assert.deepEqual(body, {
    presetId: 'fake',
    title: 'Fake',
    state: 'available',
    reached: true,
    windows
  })
  // One event for the new entry and one for its answer.
  assert.equal(events.filter(type => type === 'agent-limits:changed').length, 2)
})
