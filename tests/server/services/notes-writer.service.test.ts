import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  lstat,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  utimes,
  writeFile
} from 'node:fs/promises'
import { tmpdir, hostname } from 'node:os'
import { join } from 'node:path'
import { NotesWriter } from '../../../src/server/services/notes-writer.service.ts'

async function setup(t: { after: (fn: () => Promise<void>) => void }) {
  const root = await mkdtemp(join(tmpdir(), 'notes-writer-'))
  const writer = new NotesWriter(root)
  t.after(async () => {
    await writer.close()
    await rm(root, { recursive: true, force: true })
  })
  return { writer, root, path: join(root, '.githuman-writer.lock') }
}

test('an old empty lock requires confirmation before replacement and warning', async t => {
  const { writer, root, path } = await setup(t)
  await writeFile(path, '')
  const old = new Date(Date.now() - 60_000)
  await utimes(path, old, old)
  const warning = t.mock.method(process, 'emitWarning', () => {})
  await assert.rejects(writer.acquire(), {
    code: 'GHT_NOTES_EMPTY_WRITER_LOCK',
    statusCode: 423
  })
  assert.equal(await readFile(path, 'utf8'), '')
  assert.equal(warning.mock.callCount(), 0)
  const preview = await writer.previewEmptyLock()
  assert.equal(preview.path, path)
  assert.match(preview.version, /^[a-f0-9]{64}$/)
  await writer.recoverEmptyLock(preview.version)
  const owner = JSON.parse(await readFile(path, 'utf8'))
  assert.equal(owner.pid, process.pid)
  assert.equal(owner.host, hostname())
  assert.equal(typeof owner.token, 'string')
  assert.equal(warning.mock.callCount(), 1)
  assert.match(
    String(warning.mock.calls[0].arguments[0]),
    /empty notes writer lock/
  )
  assert.ok(String(warning.mock.calls[0].arguments[0]).includes(path))
  await writer.assertOwner()
  await assert.rejects(new NotesWriter(root).acquire(), /active writer/)
})

test('a fresh empty lock is preserved while its writer may be initializing', async t => {
  const { writer, path } = await setup(t)
  await writeFile(path, '')
  await assert.rejects(writer.acquire(), /may still be initializing/)
  assert.equal(await readFile(path, 'utf8'), '')
})

test('a nonempty invalid lock is preserved', async t => {
  const { writer, path } = await setup(t)
  await writeFile(path, 'broken')
  await assert.rejects(writer.acquire())
  assert.equal(await readFile(path, 'utf8'), 'broken')
})

test('an empty symbolic link is not removed', async t => {
  const { writer, root, path } = await setup(t)
  const target = join(root, 'target')
  await writeFile(target, '')
  await symlink(target, path)
  await assert.rejects(writer.acquire(), /symbolic link/)
  assert.equal(await readFile(target, 'utf8'), '')
})

test('a valid lock of a live process is preserved', async t => {
  const { writer, path } = await setup(t)
  const owner = JSON.stringify({
    pid: process.pid,
    host: hostname(),
    token: 'other'
  })
  await writeFile(path, owner)
  await assert.rejects(writer.acquire(), /active writer/)
  assert.equal(await readFile(path, 'utf8'), owner)
})

async function oldEmpty(path: string) {
  await writeFile(path, '')
  const old = new Date(Date.now() - 60_000)
  await utimes(path, old, old)
}

test('recovery rejects an incorrect snapshot without removing the file', async t => {
  const { writer, path } = await setup(t)
  await oldEmpty(path)
  await assert.rejects(writer.recoverEmptyLock('0'.repeat(64)), /changed/)
  assert.equal(await readFile(path, 'utf8'), '')
})

test('recovery rejects ownership published after preview', async t => {
  const { writer, path } = await setup(t)
  await oldEmpty(path)
  const preview = await writer.previewEmptyLock()
  const owner = JSON.stringify({
    pid: process.pid,
    host: hostname(),
    token: 'other'
  })
  await writeFile(path, owner)
  await assert.rejects(
    writer.recoverEmptyLock(preview.version),
    /no longer an empty/
  )
  assert.equal(await readFile(path, 'utf8'), owner)
})

test('recovery rejects a replacement empty file even with the same modification time', async t => {
  const { writer, root, path } = await setup(t)
  await oldEmpty(path)
  const preview = await writer.previewEmptyLock()
  const replacement = join(root, 'replacement')
  await oldEmpty(replacement)
  await rename(replacement, path)
  await assert.rejects(writer.recoverEmptyLock(preview.version), /changed/)
  assert.equal(await readFile(path, 'utf8'), '')
})

test('preview and recovery preserve fresh locks and symbolic links', async t => {
  const { writer, root, path } = await setup(t)
  await writeFile(path, '')
  await assert.rejects(writer.previewEmptyLock(), /initializing/)
  await assert.rejects(writer.recoverEmptyLock('0'.repeat(64)), /initializing/)
  await rm(path)
  const target = join(root, 'target')
  await oldEmpty(target)
  await symlink(target, path)
  await assert.rejects(writer.previewEmptyLock(), /empty regular file/)
  await assert.rejects(
    writer.recoverEmptyLock('0'.repeat(64)),
    /empty regular file/
  )
  assert.equal(await readFile(target, 'utf8'), '')
})

test('parallel recoveries by independent writers keep the first new owner', async t => {
  const { writer, root, path } = await setup(t)
  const other = new NotesWriter(root)
  t.after(() => other.close())
  await oldEmpty(path)
  t.mock.method(process, 'emitWarning', () => {})
  const { version } = await writer.previewEmptyLock()
  const results = await Promise.allSettled([
    writer.recoverEmptyLock(version),
    other.recoverEmptyLock(version)
  ])
  const winners = results.flatMap((result, index) =>
    result.status === 'fulfilled' ? [[writer, other][index]] : []
  )
  assert.equal(winners.length, 1)
  const failure = results.find(result => result.status === 'rejected')
  // A slow second writer can start after the first writer finished recovery.
  assert.match(
    String(failure?.reason),
    /recovery of the notes writer lock|lock changed|active writer|no longer an empty/
  )
  await winners[0].assertOwner()
  await assert.rejects(lstat(join(root, '.githuman-writer.lock.recovery')), {
    code: 'ENOENT'
  })
})

test('an existing recovery link blocks recovery and keeps the empty lock', async t => {
  const { writer, root, path } = await setup(t)
  await oldEmpty(path)
  const reservation = join(root, '.githuman-writer.lock.recovery')
  await writeFile(reservation, '')
  const { version } = await writer.previewEmptyLock()
  await assert.rejects(
    writer.recoverEmptyLock(version),
    /recovery of the notes writer lock is in progress/
  )
  assert.equal(await readFile(path, 'utf8'), '')
  assert.equal(await readFile(reservation, 'utf8'), '')
})
