import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  lstat,
  rm
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NotesService } from '../../../src/server/services/notes.service.ts'
import { createEventBus } from '../../../src/server/event-bus.ts'
import { createTestDatabase } from '../../../src/server/db/index.ts'

test('a failed group move restores previous entries and leaves catalog paths intact', async t => {
  const project = await mkdtemp(join(tmpdir(), 'notes-batch-'))
  const root = join(project, 'notes')
  await mkdir(root)
  const db = createTestDatabase()
  const service = new NotesService(project, root, false, createEventBus(), db)
  t.after(async () => {
    await service.identity.close()
    db.close()
    await rm(project, { recursive: true, force: true })
  })
  const a = await service.save('a.md', '# A')
  const b = await service.save('b.md', '# B')
  await mkdir(join(root, 'target'))
  const operation = await service.identity.operations.prepare(
    [
      { id: a.id!, from: 'a.md', to: 'target/a.md' },
      { id: b.id!, from: 'b.md', to: 'target/b.md' }
    ],
    '',
    '',
    false,
    false,
    undefined,
    undefined,
    ['a', 'b'].map(name => ({
      source: name + '.md',
      target: 'target/' + name + '.md',
      folder: false,
      fingerprint: '',
      moved: false
    }))
  )
  await writeFile(join(root, 'target/b.md'), '# Collision')
  await assert.rejects(service.identity.operations.execute(operation))
  assert.match(await readFile(join(root, 'a.md'), 'utf8'), /# A/)
  assert.match(await readFile(join(root, 'b.md'), 'utf8'), /# B/)
  assert.equal(service.identity.catalog.get(a.id!)!.path, 'a.md')
  assert.equal(service.identity.catalog.operations().length, 0)
})

test('folder archive rollback checks identity and preserves an occupied destination', async t => {
  const root = await mkdtemp(join(tmpdir(), 'notes-archive-'))
  const db = createTestDatabase()
  const service = new NotesService(root, root, false, createEventBus(), db)
  t.after(async () => {
    await service.identity.close()
    db.close()
    await rm(root, { recursive: true, force: true })
  })
  await mkdir(join(root, 'folder'))
  const stat = await lstat(join(root, 'folder'))
  const fingerprint = stat.dev + ':' + stat.ino
  const id = '00000000-0000-4000-8000-000000000001'
  await service.repository.archiveFolder('folder', id, fingerprint)
  await assert.rejects(service.repository.restoreFolder('folder', id, 'wrong'))
  await mkdir(join(root, 'folder'))
  await assert.rejects(
    service.repository.restoreFolder('folder', id, fingerprint)
  )
  await rm(join(root, 'folder'), { recursive: true })
  await service.repository.restoreFolder('folder', id, fingerprint)
  assert.equal((await lstat(join(root, 'folder'))).ino, stat.ino)
})

test('group recovery detects a disk move made before its journal checkpoint', async t => {
  const project = await mkdtemp(join(tmpdir(), 'notes-batch-recovery-'))
  const root = join(project, 'notes')
  await mkdir(root)
  const db = createTestDatabase()
  const service = new NotesService(project, root, false, createEventBus(), db)
  t.after(async () => {
    await service.identity.close()
    db.close()
    await rm(project, { recursive: true, force: true })
  })
  const a = await service.save('a.md', '# A')
  const b = await service.save('b.md', '# B')
  await service.folder('target')
  const operation = await service.identity.operations.prepare(
    [
      { id: a.id!, from: 'a.md', to: 'target/a.md' },
      { id: b.id!, from: 'b.md', to: 'target/b.md' }
    ],
    '',
    '',
    false,
    false,
    undefined,
    undefined,
    ['a', 'b'].map(name => ({
      source: name + '.md',
      target: 'target/' + name + '.md',
      folder: false,
      fingerprint: '',
      moved: false
    }))
  )
  await service.repository.moveEntry('a.md', 'target/a.md', false)
  await service.identity.operations.recover()
  assert.equal((await service.read('target/a.md')).id, a.id)
  assert.equal((await service.read('target/b.md')).id, b.id)
  assert.equal(service.identity.catalog.operations().length, 0)
  await service.identity.operations.recover()
  assert.equal(service.identity.catalog.get(a.id!)!.path, 'target/a.md')
  assert.equal(operation.committed, false)
})

test('group recovery checks disk state after rollback before its journal checkpoint', async t => {
  const project = await mkdtemp(join(tmpdir(), 'notes-batch-rollback-'))
  const root = join(project, 'notes')
  await mkdir(root)
  const db = createTestDatabase()
  const service = new NotesService(project, root, false, createEventBus(), db)
  t.after(async () => {
    await service.identity.close()
    db.close()
    await rm(project, { recursive: true, force: true })
  })
  const a = await service.save('a.md', '# A')
  await service.folder('target')
  const operation = await service.identity.operations.prepare(
    [{ id: a.id!, from: 'a.md', to: 'target/a.md' }],
    '',
    '',
    false,
    false,
    undefined,
    undefined,
    [
      {
        source: 'a.md',
        target: 'target/a.md',
        folder: false,
        fingerprint: '',
        moved: false
      }
    ]
  )
  await service.repository.moveEntry('a.md', 'target/a.md', false)
  const entry = operation.entries?.[0]
  assert.ok(entry)
  entry.moved = true
  service.identity.catalog.operation(operation)
  await service.repository.moveEntry('target/a.md', 'a.md', false)
  await service.identity.operations.recover()
  assert.match(await readFile(join(root, 'target/a.md'), 'utf8'), /# A/)
  assert.equal(service.identity.catalog.get(a.id!)!.path, 'target/a.md')
  assert.equal(service.identity.catalog.operations().length, 0)
})

test('recovery preserves a replacement at a checkpointed batch destination', async t => {
  const project = await mkdtemp(join(tmpdir(), 'notes-batch-replacement-'))
  const root = join(project, 'notes')
  await mkdir(root)
  const db = createTestDatabase()
  const service = new NotesService(project, root, false, createEventBus(), db)
  t.after(async () => {
    await service.identity.close()
    db.close()
    await rm(project, { recursive: true, force: true })
  })
  const a = await service.save('a.md', '# A')
  await service.folder('target')
  const operation = await service.identity.operations.prepare(
    [{ id: a.id!, from: 'a.md', to: 'target/a.md' }],
    '',
    '',
    false,
    false,
    undefined,
    undefined,
    [
      {
        source: 'a.md',
        target: 'target/a.md',
        folder: false,
        fingerprint: '',
        moved: false
      }
    ]
  )
  await service.repository.moveEntry('a.md', 'target/a.md', false)
  const entry = operation.entries?.[0]
  assert.ok(entry)
  entry.moved = true
  service.identity.catalog.operation(operation)
  // Keep the original inode alive so the replacement cannot reuse it.
  await service.repository.moveEntry('target/a.md', 'original.md', false)
  await writeFile(join(root, 'target/a.md'), '# Replacement')
  await service.identity.operations.recover()
  assert.equal(
    await readFile(join(root, 'target/a.md'), 'utf8'),
    '# Replacement'
  )
  assert.match(await readFile(join(root, 'original.md'), 'utf8'), /# A/)
  assert.equal(await service.repository.exists('a.md'), false)
  assert.equal(service.identity.catalog.get(a.id!)!.path, 'a.md')
  assert.equal(service.identity.catalog.operations().length, 1)
})
