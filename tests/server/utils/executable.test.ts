import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isOnPath } from '../../../src/server/utils/executable.ts'

test('isOnPath handles absolute paths and PATH lookups', () => {
  assert.ok(isOnPath(process.execPath))
  assert.ok(!isOnPath('/definitely/not/here'))
  assert.ok(isOnPath('node', process.execPath.replace(/\/node$/, '')))
  assert.ok(!isOnPath('node', ''))
})

test('resolveOnPath returns absolute executable files and skips directories', async t => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } =
    await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join, relative, delimiter } = await import('node:path')
  const { resolveOnPath } =
    await import('../../../src/server/utils/executable.ts')
  const dir = mkdtempSync(join(tmpdir(), 'githuman-executable-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const bad = join(dir, 'bad')
  const good = join(dir, 'good')
  mkdirSync(bad)
  mkdirSync(good)
  mkdirSync(join(bad, 'binary'))
  writeFileSync(join(good, 'binary'), '', { mode: 0o755 })
  writeFileSync(join(good, 'blocked'), '', { mode: 0o644 })
  assert.equal(
    resolveOnPath('binary', [bad, good].join(delimiter)),
    join(good, 'binary')
  )
  // Relative PATH entries resolve against the server cwd and are not trusted.
  assert.equal(
    resolveOnPath('binary', relative(process.cwd(), good)),
    undefined
  )
  assert.equal(resolveOnPath('blocked', good), undefined)
  assert.equal(resolveOnPath(good), undefined)
  assert.equal(resolveOnPath('binary', ''), undefined)
})
