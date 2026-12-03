import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { AgentSession } from '../../../../src/server/services/agent/agent-session.ts'
import { createSessionRegistry } from '../../../../src/server/services/agent/session-registry.ts'

// Keep cleanup tests independent of the installed agent and provider credentials.
const AGENT = join(import.meta.dirname, '../../fixtures/deletable-acp-agent.ts')

async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 8_000
  while (!check()) {
    assert.ok(Date.now() < deadline, 'timed out')
    await delay(20)
  }
}

function fixture(t: TestContext, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'githuman-delete-'))
  const log = join(dir, 'log')
  const lines = () => {
    try {
      return readFileSync(log, 'utf8').trim().split('\n')
    } catch {
      return []
    }
  }
  const alive = () => {
    const pid = Number(lines()[0]?.split(':')[1])
    if (!pid) return false
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  t.after(() => {
    if (alive()) process.kill(Number(lines()[0]?.split(':')[1]), 'SIGKILL')
    rmSync(dir, { recursive: true, force: true })
  })
  return {
    lines,
    alive,
    preset: {
      id: 'fake',
      title: 'Fake',
      command: process.execPath,
      args: [AGENT],
      autoApprovesEdits: false,
      env: { FAKE_LOG: log, ...env }
    }
  }
}

for (const mode of ['success', 'error', 'timeout', 'unsupported']) {
  test(`probe deletion: ${mode}, synchronous close and bounded process exit`, async t => {
    const f = fixture(t, { FAKE_DELETE: mode, FAKE_IGNORE_TERM: '1' })
    const registry = createSessionRegistry({
      presets: [f.preset],
      repositoryPath: process.cwd()
    })
    t.after(() => registry.closeAll())
    const probe = await registry.openProbe('fake')
    probe.close()
    probe.close()
    assert.deepEqual(registry.list(), [])
    await until(() => !f.alive())
    assert.equal(
      f.lines().filter(line => line.startsWith('delete:')).length,
      mode === 'unsupported' ? 0 : 1
    )
    assert.equal(f.lines().includes('deleted'), mode === 'success')
    assert.ok(f.lines().includes('term'))
  })
}

test('ordinary chats preserve agent history', async t => {
  const f = fixture(t)
  const session = new AgentSession({
    preset: f.preset,
    name: 'Chat',
    cwd: process.cwd()
  })
  t.after(() => session.close())
  await session.start()
  assert.equal(session.status, 'ready')
  session.close()
  assert.equal(session.status, 'closed')
  await until(() => !f.alive())
  assert.ok(!f.lines().some(line => line.startsWith('delete:')))
})

for (const phase of ['INIT', 'NEW']) {
  test(`close during ${phase} handshake cannot restore ready`, async t => {
    const f = fixture(t, { [`FAKE_${phase}_DELAY`]: '500' })
    const session = new AgentSession({
      preset: f.preset,
      name: 'Probe',
      cwd: process.cwd(),
      deleteOnClose: true
    })
    const started = session.start()
    await until(() =>
      f.lines().includes(phase === 'INIT' ? 'initialize' : 'new')
    )
    session.close()
    assert.equal(session.status, 'closed')
    await started
    await until(() => !f.alive())
    assert.equal(session.status, 'closed')
    assert.ok(
      !session
        .replay(0)
        .envelopes.some(
          item => item.event.type === 'status' && item.event.status === 'ready'
        )
    )
  })
}

test('closing before start never spawns a process', async t => {
  const f = fixture(t)
  const session = new AgentSession({
    preset: f.preset,
    name: 'Probe',
    cwd: process.cwd(),
    deleteOnClose: true
  })
  session.close()
  await session.start()
  assert.deepEqual(f.lines(), [])
})

test('failure after session/new still deletes the session', async t => {
  const f = fixture(t)
  const session = new AgentSession({
    preset: f.preset,
    name: 'Probe',
    cwd: process.cwd(),
    deleteOnClose: true,
    launch: {
      templateId: 'test',
      templateRevision: 1,
      presetId: 'fake',
      modelId: 'missing',
      level: 'high'
    }
  })
  await session.start()
  assert.equal(session.status, 'closed')
  assert.match(session.info().error ?? '', /model setting/)
  await until(() => !f.alive())
  assert.ok(f.lines().includes('delete:delete-me'))
})

test('closeAll stops probes synchronously, skipping the ACP deletion', async t => {
  const fixtures = [
    fixture(t, { FAKE_DELETE: 'timeout' }),
    fixture(t, { FAKE_DELETE: 'timeout' })
  ]
  fixtures[1].preset.id = 'second'
  const registry = createSessionRegistry({
    presets: fixtures.map(f => f.preset),
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  await Promise.all(fixtures.map(f => registry.openProbe(f.preset.id)))
  registry.closeAll()
  // Server shutdown cannot wait for the asynchronous ACP session deletion:
  // the process exits right after closeAll, so the children must be stopped
  // synchronously instead.
  assert.ok(
    fixtures.every(f => !f.lines().some(line => line.startsWith('delete:')))
  )
  await until(() => fixtures.every(f => !f.alive()))
})

test('late setting responses cannot change a closed session', async t => {
  const f = fixture(t, { FAKE_DELETE: 'timeout', FAKE_CONFIG_DELAY: '100' })
  const session = new AgentSession({
    preset: f.preset,
    name: 'Probe',
    cwd: process.cwd(),
    deleteOnClose: true
  })
  t.after(() => session.close())
  await session.start()
  const setting = session.setConfig('model', 'm2')
  await until(() => f.lines().includes('config'))
  session.close()
  const eventCount = session.replay(0).envelopes.length
  await setting
  assert.ok(f.lines().includes('configured'))
  assert.equal(session.status, 'closed')
  assert.equal(session.state().config[0]?.currentValue, 'm1')
  assert.equal(session.replay(0).envelopes.length, eventCount)
  await until(() => !f.alive())
})
