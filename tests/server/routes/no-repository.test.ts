import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  realpathSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { buildApp } from '../../../src/server/app.ts'
import { createEventBus } from '../../../src/server/event-bus.ts'

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ght-nogit-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('mode without a repository: app-info, tree, file read and git info work', async t => {
  const dir = tempDir(t)
  mkdirSync(join(dir, 'src'))
  writeFileSync(join(dir, 'src', 'a.ts'), 'one\ntwo')
  const app = buildApp({
    repositoryPath: dir,
    repositoryUnavailable: 'not_repository'
  })
  t.after(() => app.close())

  assert.deepEqual((await app.inject('/api/app-info')).json().repository, {
    available: false,
    reason: 'not_repository'
  })
  assert.deepEqual((await app.inject('/api/git/info')).json().branch, null)
  assert.deepEqual((await app.inject('/api/git/tree/WORKTREE')).json(), {
    ref: 'WORKTREE',
    files: ['src/a.ts'],
    truncated: false
  })
  const file = await app.inject('/api/git/file/src/a.ts?ref=WORKTREE')
  assert.equal(file.statusCode, 200)
  assert.equal(file.json().lineCount, 2)
})

test('mode without a repository: Git routes answer 409', async t => {
  const dir = tempDir(t)
  const app = buildApp({
    repositoryPath: dir,
    repositoryUnavailable: 'not_repository'
  })
  t.after(() => app.close())

  for (const url of [
    '/api/git/tree/HEAD',
    '/api/git/file/a.ts?ref=HEAD',
    '/api/diff/staged/files',
    '/api/reviews',
    '/api/reviews/x/comments'
  ]) {
    const response = await app.inject(url)
    assert.equal(response.statusCode, 409, url)
    assert.equal(response.json().code, 'GHT_GIT_NOT_REPOSITORY', url)
  }
  const stage = await app.inject({
    method: 'POST',
    url: '/api/git/stage',
    payload: {}
  })
  assert.equal(stage.statusCode, 409)
})

test('git init switches the server to the mode with a repository', async t => {
  const dir = tempDir(t)
  const eventBus = createEventBus()
  const types: string[] = []
  eventBus.subscribe(event => types.push(event.type))
  const app = buildApp({
    repositoryPath: dir,
    repositoryUnavailable: 'not_repository',
    watchFiles: true,
    eventBus
  })
  t.after(() => app.close())

  execFileSync('git', ['init', '-q'], { cwd: dir })
  const deadline = Date.now() + 8000
  while (!types.includes('repository:changed') && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 100))
  }

  assert.ok(types.includes('repository:changed'))
  assert.deepEqual((await app.inject('/api/app-info')).json().repository, {
    available: true,
    reason: null
  })
  assert.equal((await app.inject('/api/reviews')).statusCode, 200)
})
