import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import {
  describeUnavailable,
  detectRepository
} from '../../../src/server/utils/detect-repository.ts'
import { createTempGitRepo } from '../helpers/git-fixture.ts'

function tempDir(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), 'ght-detect-')))
}

test('detectRepository reports not_repository for a plain directory', async t => {
  const dir = tempDir()
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const result = await detectRepository(dir)

  assert.equal(result.available, false)
  assert.equal(!result.available && result.reason, 'not_repository')
  assert.equal(describeUnavailable(result as never), null)
})

test('detectRepository finds the top level from a nested directory', async t => {
  const fixture = await createTempGitRepo()
  t.after(fixture.cleanup)
  const nested = join(fixture.dir, 'a', 'b')
  mkdirSync(nested, { recursive: true })

  const result = await detectRepository(nested)

  assert.equal(result.available, true)
  assert.equal(
    result.available && realpathSync(result.toplevel),
    realpathSync(fixture.dir)
  )
})

test('detectRepository accepts a repository without commits', async t => {
  const dir = tempDir()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q'], { cwd: dir })

  assert.equal((await detectRepository(dir)).available, true)
})

test('detectRepository reports git_unavailable when git cannot start', async t => {
  const dir = tempDir()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const original = process.env.PATH
  process.env.PATH = ''
  t.after(() => {
    process.env.PATH = original
  })

  const result = await detectRepository(dir)

  assert.equal(!result.available && result.reason, 'git_unavailable')
  assert.match(describeUnavailable(result as never) ?? '', /git_unavailable/)
})

test('detectRepository reports not_repository for a bare repository', async t => {
  const dir = tempDir()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', '--bare'], { cwd: dir })

  const result = await detectRepository(dir)

  assert.equal(!result.available && result.reason, 'not_repository')
})
