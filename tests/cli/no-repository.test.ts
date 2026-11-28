import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Entry point of the CLI.
const CLI_PATH = join(import.meta.dirname, '../../src/cli/index.ts')

for (const command of ['list', 'export']) {
  test(`${command} outside a repository exits with 1 and creates no files`, t => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ght-cli-nogit-')))
    t.after(() => rmSync(dir, { recursive: true, force: true }))

    const result = spawnSync(
      process.execPath,
      [CLI_PATH, command, ...(command === 'export' ? ['some-id'] : [])],
      { cwd: dir, encoding: 'utf-8' }
    )

    assert.equal(result.status, 1)
    assert.match(result.stderr, /No Git repository \(not_repository\)/)
    assert.equal(existsSync(join(dir, '.githuman')), false)
  })
}
