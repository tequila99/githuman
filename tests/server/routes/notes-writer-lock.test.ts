import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  utimes,
  writeFile
} from 'node:fs/promises'
import { tmpdir, hostname } from 'node:os'
import { join } from 'node:path'
import { buildApp } from '../../../src/server/app.ts'
import type { NotesWriterLock } from '../../../src/shared/notes/types.ts'

test('empty lock recovery needs explicit confirmation and rechecks ownership', async t => {
  const project = await mkdtemp(join(tmpdir(), 'notes-lock-route-'))
  t.after(() => rm(project, { recursive: true, force: true }))
  const root = join(project, '.githuman/notes')
  await mkdir(root, { recursive: true })
  const path = join(root, '.githuman-writer.lock')
  await writeFile(path, '')
  const old = new Date(Date.now() - 60_000)
  await utimes(path, old, old)
  const app = buildApp({ projectPath: project })
  t.after(() => app.close())

  const blocked = await app.inject('/api/notes')
  assert.equal(blocked.statusCode, 423, blocked.body)
  assert.equal(blocked.json().code, 'GHT_NOTES_EMPTY_WRITER_LOCK')
  assert.equal(await readFile(path, 'utf8'), '')
  const preview = await app.inject('/api/notes/writer-lock')
  assert.equal(preview.statusCode, 200, preview.body)
  assert.equal(preview.headers['cache-control'], 'no-store')
  const lock = preview.json<NotesWriterLock>()
  assert.deepEqual(Object.keys(lock).sort(), ['path', 'version'])
  assert.equal(lock.path, path)
  assert.match(lock.version, /^[a-f0-9]{64}$/)

  for (const payload of [
    { version: lock.version },
    { version: lock.version, confirmed: false }
  ]) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/notes/writer-lock/recover',
      payload
    })
    assert.equal(response.statusCode, 400, response.body)
    assert.equal(await readFile(path, 'utf8'), '')
  }
  for (const method of ['GET', 'POST'] as const) {
    const response = await app.inject({
      method,
      url:
        method === 'GET'
          ? '/api/notes/writer-lock'
          : '/api/notes/writer-lock/recover',
      headers: { host: 'localhost', origin: 'https://foreign.example' },
      ...(method === 'POST'
        ? { payload: { version: lock.version, confirmed: true } }
        : {})
    })
    assert.equal(response.statusCode, 403, response.body)
  }
  const wrongVersion = await app.inject({
    method: 'POST',
    url: '/api/notes/writer-lock/recover',
    payload: { version: '0'.repeat(64), confirmed: true }
  })
  assert.equal(wrongVersion.statusCode, 400, wrongVersion.body)
  assert.equal(await readFile(path, 'utf8'), '')

  const owner = JSON.stringify({
    pid: process.pid,
    host: hostname(),
    token: 'other'
  })
  await writeFile(path, owner)
  const changed = await app.inject({
    method: 'POST',
    url: '/api/notes/writer-lock/recover',
    payload: { version: lock.version, confirmed: true }
  })
  assert.equal(changed.statusCode, 400, changed.body)
  assert.equal(await readFile(path, 'utf8'), owner)

  await writeFile(path, '')
  await utimes(path, old, old)
  const next = (
    await app.inject('/api/notes/writer-lock')
  ).json<NotesWriterLock>()
  const warning = t.mock.method(process, 'emitWarning', () => {})
  const recovered = await app.inject({
    method: 'POST',
    url: '/api/notes/writer-lock/recover',
    payload: { version: next.version, confirmed: true }
  })
  assert.equal(recovered.statusCode, 204, recovered.body)
  assert.equal(warning.mock.callCount(), 1)
  const current = JSON.parse(await readFile(path, 'utf8'))
  assert.equal(current.pid, process.pid)
  assert.equal(current.host, hostname())
  const created = await app.inject({
    method: 'POST',
    url: '/api/notes/document',
    payload: { path: 'after.md', text: 'Recovered' }
  })
  assert.equal(created.statusCode, 201, created.body)
  assert.match(await readFile(join(root, 'after.md'), 'utf8'), /Recovered/)
  const replay = await app.inject({
    method: 'POST',
    url: '/api/notes/writer-lock/recover',
    payload: { version: next.version, confirmed: true }
  })
  assert.equal(replay.statusCode, 400, replay.body)
})
