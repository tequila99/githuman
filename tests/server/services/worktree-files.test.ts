import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  symlinkSync,
  rmSync,
  realpathSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { listWorktreeFiles } from '../../../src/server/services/worktree-files.service.ts'

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ght-tree-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('listWorktreeFiles lists files, skips ignored names and symbolic links', async t => {
  const dir = tempDir(t)
  const outside = tempDir(t)
  writeFileSync(join(outside, 'secret.txt'), 's')
  mkdirSync(join(dir, 'src'))
  mkdirSync(join(dir, 'node_modules'))
  mkdirSync(join(dir, '.git'))
  writeFileSync(join(dir, 'a.txt'), 'a')
  writeFileSync(join(dir, 'src', 'b.ts'), 'b')
  writeFileSync(join(dir, 'node_modules', 'x.js'), 'x')
  writeFileSync(join(dir, '.git', 'HEAD'), 'h')
  symlinkSync(outside, join(dir, 'link'))
  symlinkSync(join(outside, 'secret.txt'), join(dir, 'file-link'))

  const result = await listWorktreeFiles(dir)

  assert.deepEqual(result, { files: ['a.txt', 'src/b.ts'], truncated: false })
})
