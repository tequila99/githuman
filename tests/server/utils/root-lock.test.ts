import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RootLock } from '../../../src/server/utils/root-lock.ts'
import { processStartTime } from '../../../src/server/utils/process.ts'

const LOCK = 'test.lock'
const MODULE = fileURLToPath(
  new URL('../../../src/server/utils/root-lock.ts', import.meta.url)
)

// A child process takes the lock, prints the result and waits for stdin to close.
function child(dir: string) {
  const script = `
    import { RootLock } from ${JSON.stringify(MODULE)}
    const lock = new RootLock(${JSON.stringify(dir)}, ${JSON.stringify(LOCK)})
    const result = await lock.acquire()
    process.stdout.write(JSON.stringify(result) + '\\n')
    process.stdin.resume()
    process.stdin.on('end', async () => { await lock.release(); process.exit(0) })
  `
  const proc = spawn(
    process.execPath,
    ['--no-warnings', '--input-type=module', '-e', script],
    {
      stdio: ['pipe', 'pipe', 'inherit']
    }
  )
  const result = new Promise<{ ok: boolean }>(resolve => {
    proc.stdout.once('data', data => resolve(JSON.parse(String(data))))
  })
  return { proc, result }
}

test('two processes: the second is refused while the first runs', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'root-lock-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const first = child(dir)
  t.after(() => first.proc.kill('SIGKILL'))
  assert.equal((await first.result).ok, true)
  const mine = new RootLock(dir, LOCK)
  const refused = await mine.acquire()
  assert.equal(refused.ok, false)
  // A crash leaves the lock file. The dead PID makes it stale.
  first.proc.kill('SIGKILL')
  await once(first.proc, 'exit')
  assert.deepEqual(await mine.acquire(), { ok: true })
  await mine.release()
})

test('a reused PID with another start time is stale; release keeps a foreign lock', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'root-lock-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const started = processStartTime(process.pid)
  if (started === null) {
    t.skip('no /proc on this platform')
    return
  }
  await writeFile(
    join(dir, LOCK),
    JSON.stringify({
      pid: process.pid,
      host: hostname(),
      started: 'other',
      nonce: 'x'
    })
  )
  const lock = new RootLock(dir, LOCK)
  assert.deepEqual(await lock.acquire(), { ok: true })
  const foreign = JSON.stringify({
    pid: 1,
    host: hostname(),
    started: null,
    nonce: 'foreign'
  })
  await writeFile(join(dir, LOCK), foreign)
  await lock.release()
  assert.equal(
    await readFile(join(dir, LOCK), 'utf8'),
    foreign,
    'another nonce is not removed'
  )
})

test('a live owner, a foreign host and an unreadable lock refuse the lock', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'root-lock-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const cases = [
    JSON.stringify({
      pid: process.pid,
      host: hostname(),
      started: processStartTime(process.pid),
      nonce: 'x'
    }),
    JSON.stringify({
      pid: 999999,
      host: 'elsewhere',
      started: null,
      nonce: 'x'
    }),
    'garbage'
  ]
  for (const text of cases) {
    await writeFile(join(dir, LOCK), text)
    const result = await new RootLock(dir, LOCK).acquire()
    assert.equal(result.ok, false, text)
    assert.equal(
      await readFile(join(dir, LOCK), 'utf8'),
      text,
      'a refused lock stays'
    )
  }
})

test('two processes cleaning one stale lock: exactly one wins', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'root-lock-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(
    join(dir, LOCK),
    JSON.stringify({
      pid: 999999999,
      host: hostname(),
      started: null,
      nonce: 'dead'
    })
  )
  const children = [child(dir), child(dir), child(dir)]
  t.after(() => children.forEach(item => item.proc.kill('SIGKILL')))
  const results = await Promise.all(children.map(item => item.result))
  assert.equal(results.filter(result => result.ok).length, 1)
})
