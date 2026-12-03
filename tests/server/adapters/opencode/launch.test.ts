import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { AgentSession } from '../../../../src/server/services/agent/agent-session.ts'

// Import in a fresh process to test the descriptor frozen at module load.
const MODULE = pathToFileURL(
  join(process.cwd(), 'src/server/adapters/opencode/launch.ts')
).href

for (const source of [
  'path',
  'relative',
  'home',
  'missing',
  'not-executable'
]) {
  test(`OpenCode executable resolution: ${source}`, t => {
    const dir = mkdtempSync(join(tmpdir(), 'githuman-opencode-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const bin = join(dir, 'bin')
    const home = join(dir, '.opencode/bin')
    mkdirSync(bin)
    mkdirSync(home, { recursive: true })
    if (source !== 'missing') {
      writeFileSync(join(home, 'opencode'), '', {
        mode: source === 'not-executable' ? 0o644 : 0o755
      })
    }
    if (source === 'path' || source === 'relative') {
      writeFileSync(join(bin, 'opencode'), '', { mode: 0o755 })
    }
    const result = JSON.parse(
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `
      import { localOpencodeLaunch, isLocalOpencodeLaunch } from ${JSON.stringify(MODULE)};
      const launch = localOpencodeLaunch();
      const preset = { id: 'custom', title: 'Custom', ...launch, autoApprovesEdits: true };
      process.env.PATH = '/changed';
      process.stdout.write(JSON.stringify({ launch, trusted: isLocalOpencodeLaunch(preset),
        extra: isLocalOpencodeLaunch({ ...preset, args: ['acp', '--extra'] }),
        missing: isLocalOpencodeLaunch({ ...preset, args: [] }),
        changed: isLocalOpencodeLaunch({ ...preset, command: 'opencode' }),
        env: isLocalOpencodeLaunch({ ...preset, env: { PATH: '/changed' } }),
        fresh: localOpencodeLaunch() }));
    `
        ],
        {
          cwd: dir,
          env: {
            ...process.env,
            HOME: dir,
            PATH: source === 'relative' ? 'bin' : bin
          },
          encoding: 'utf8'
        }
      )
    )
    const available = source !== 'missing' && source !== 'not-executable'
    // A relative PATH entry is not trusted: resolution falls back to the
    // home installation.
    const command =
      source === 'path'
        ? join(bin, 'opencode')
        : available
          ? join(home, 'opencode')
          : 'opencode'
    assert.deepEqual(result.launch, { command, args: ['acp'] })
    assert.deepEqual(result.fresh, result.launch)
    assert.equal(result.trusted, available)
    assert.equal(result.env, available)
    assert.equal(result.extra, false)
    assert.equal(result.missing, false)
    assert.equal(result.changed, false)
  })
}

for (const preset of [
  { id: 'opencode', command: 'githuman-must-never-spawn' },
  { id: 'custom', command: '/missing/opencode' },
  { id: 'custom', command: 'opencode' }
]) {
  test(`OpenCode validator is rejected before spawn: ${preset.id}/${preset.command}`, async () => {
    const session = new AgentSession({
      preset: {
        ...preset,
        title: 'OpenCode',
        args: ['acp'],
        autoApprovesEdits: true
      },
      name: 'Validation',
      kind: 'validation',
      cwd: process.cwd()
    })
    await session.start()
    assert.equal(session.status, 'closed')
    assert.match(
      session.info().error ?? '',
      /OpenCode validation requires the trusted local OpenCode launcher/
    )
  })
}
