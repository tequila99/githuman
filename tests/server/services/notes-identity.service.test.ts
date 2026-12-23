import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  readdir,
  lstat,
  symlink,
  rename,
  rm
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NotesService } from '../../../src/server/services/notes.service.ts'
import { createEventBus } from '../../../src/server/event-bus.ts'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import { splitNote } from '../../../src/shared/notes/document.ts'

async function setup(t: { after: (fn: () => Promise<void>) => void }) {
  const project = await mkdtemp(join(tmpdir(), 'note-identity-'))
  const root = join(project, 'notes')
  await mkdir(root)
  const db = createTestDatabase()
  const service = new NotesService(project, root, false, createEventBus(), db)
  t.after(async () => {
    await service.identity.close()
    db.close()
    await rm(project, { recursive: true, force: true })
  })
  return { service, root, db }
}

test('registration is read-only, optional IDs retain identity, and routes reject wrong storage', async t => {
  const { service, root } = await setup(t)
  await writeFile(join(root, 'a.md'), '# A')
  const first = await service.read('a.md')
  assert.ok(first.id)
  assert.equal(await readFile(join(root, 'a.md'), 'utf8'), '# A')
  const saved = await service.save('a.md', '# Changed', first.version)
  assert.equal(saved.id, first.id)
  await assert.rejects(
    service.identity.readId(first.id, '00000000-0000-4000-8000-000000000000'),
    { statusCode: 400 }
  )
})

test('rename and move preserve UUID and patch both directions, resources and reference links', async t => {
  const { service } = await setup(t)
  const b = await service.save('folder/B.md', '# B')
  const a = await service.save(
    'A.md',
    '[B](folder/B.md#heading)\n\n[B2][b]\n\n[b]: folder/B.md "title"'
  )
  await service.rename('folder/B.md', 'C.md', false)
  const moved = await service.read('folder/C.md')
  assert.equal(moved.id, b.id)
  assert.ok((await service.read('A.md')).text.includes('folder/C.md#heading'))
  const disk = await service.read('folder/C.md')
  await service.save(
    disk.path,
    disk.text +
      '\n[A](../A.md) ![local](../assets/pic.png) ![server](/api/notes/assets/test.png)',
    disk.version
  )
  await service.rename('folder/C.md', 'D.md', false, 'deep/nested/D.md')
  const result = await service.read('deep/nested/D.md')
  assert.ok(result.text.includes('[A](../../A.md)'))
  assert.ok(result.text.includes('![local](../../assets/pic.png)'))
  assert.ok(result.text.includes('![server](/api/notes/assets/test.png)'))
  const graph = await service.identity.graph()
  assert.ok(
    graph.edges.some(edge => edge.sourceId === a.id && edge.targetId === b.id)
  )
})

test('external rename with ID repairs links, absence keeps targets and reused path cannot hijack them', async t => {
  const { service, root } = await setup(t)
  const b = await service.save('B.md', '# B')
  const a = await service.save('A.md', '[B](B.md)')
  await rename(join(root, 'B.md'), join(root, 'C.md'))
  await service.index()
  assert.equal((await service.read('C.md')).id, b.id)
  assert.ok((await service.read('A.md')).text.includes('[B](C.md)'))
  await rm(join(root, 'C.md'))
  const now = Date.now()
  const clock = mock.method(Date, 'now', () => now)
  await service.index()
  clock.mock.restore()
  const later = mock.method(Date, 'now', () => now + 3000)
  await service.index()
  later.mock.restore()
  assert.equal(
    (await service.identity.descriptor(b.id!, b.storageId!)).note.presence,
    'missing'
  )
  await service.save('C.md', '# New')
  const source = await service.read('A.md')
  const resolved = await service.identity.resolve(
    a.id!,
    a.storageId!,
    source.text,
    'C.md'
  )
  assert.equal(resolved.id, b.id)
  assert.equal(splitNote(source.text).body, '[B](C.md)')
})

test('unfinished link rewrite survives conflict, retry does not overwrite external text', async t => {
  const { service, root } = await setup(t)
  await service.save('B.md', '# B')
  await service.save('A.md', '[B](B.md)')
  const original = service.repository.moveEntry.bind(service.repository)
  const move = mock.method(
    service.repository,
    'moveEntry',
    async (...args: Parameters<typeof original>) => {
      await original(...args)
      await writeFile(join(root, 'A.md'), 'External [B](B.md)')
    }
  )
  const result = await service.rename('B.md', 'C.md', false)
  move.mock.restore()
  assert.equal(result.complete, false)
  assert.equal(await readFile(join(root, 'A.md'), 'utf8'), 'External [B](B.md)')
  await service.identity.retry()
  assert.equal(await readFile(join(root, 'A.md'), 'utf8'), 'External [B](C.md)')
  assert.equal(service.identity.catalog.operations().length, 0)
})

test('duplicate YAML IDs remain separate, removing ID is harmless, and a second writer is rejected', async t => {
  const { service, root } = await setup(t)
  const a = await service.save('A.md', '# A')
  await writeFile(join(root, 'Copy.md'), a.text)
  const index = await service.index()
  const copy = index.entries.find(entry => entry.path === 'Copy.md')!
  assert.notEqual(copy.id, a.id)
  assert.ok(index.issues?.some(issue => issue.kind === 'metadata'))
  const withoutId = await service.identity.saveId(
    a.id!,
    a.storageId!,
    '# No ID',
    a.version
  )
  assert.equal(withoutId.id, a.id)
  const second = new NotesService(root, root, false, createEventBus())
  await assert.rejects(second.index(), /active writer/)
  await second.identity.close()
  await assert.rejects(
    service.identity.saveId(
      a.id!,
      a.storageId!,
      '---\ntags: invalid\n---\n',
      withoutId.version
    ),
    { statusCode: 400 }
  )
})

test('same-path return without ID needs confirmation and missing storage does not delete identities', async t => {
  const { service, root } = await setup(t)
  await writeFile(join(root, 'A.md'), 'Original')
  const a = await service.read('A.md')
  await rm(join(root, 'A.md'))
  const now = Date.now()
  const clock = mock.method(Date, 'now', () => now)
  await service.index()
  clock.mock.restore()
  const later = mock.method(Date, 'now', () => now + 3000)
  await service.index()
  later.mock.restore()
  await writeFile(join(root, 'A.md'), 'Restored externally')
  const index = await service.index()
  const candidate = index.entries.find(entry => entry.path === 'A.md')!
  assert.notEqual(candidate.id, a.id)
  const issue = index.issues!.find(
    item => item.noteId === a.id && item.candidateId === candidate.id
  )!
  assert.ok(issue)
  await service.identity.resolveIdentity(issue.id, true)
  assert.equal((await service.read('A.md')).id, a.id)
  assert.equal(
    (await service.identity.descriptor(candidate.id!, a.storageId!)).note.id,
    a.id
  )
  await rename(root, root + '-offline')
  await assert.rejects(service.index(), /unavailable/)
  assert.equal(service.identity.catalog.get(a.id!)!.presence, 'present')
  await rename(root + '-offline', root)
})

test('operation recovery after an interrupted move is idempotent and preserves identities', async t => {
  const { service, root, db } = await setup(t)
  const b = await service.save('B.md', '# B')
  await service.save('A.md', '[B](B.md)')
  const original = service.repository.moveEntry.bind(service.repository)
  const crash = mock.method(
    service.repository,
    'moveEntry',
    async (...args: Parameters<typeof original>) => {
      await original(...args)
      throw new Error('Simulated interruption after the filesystem move')
    }
  )
  await assert.rejects(
    service.rename('B.md', 'C.md', false),
    /Simulated interruption/
  )
  crash.mock.restore()
  assert.equal(service.identity.catalog.operations().length, 1)
  await service.identity.close()
  const restarted = new NotesService(root, root, false, createEventBus(), db)
  t.after(() => restarted.identity.close())
  await restarted.index()
  assert.equal((await restarted.read('C.md')).id, b.id)
  assert.ok((await restarted.read('A.md')).text.includes('[B](C.md)'))
  assert.equal(restarted.identity.catalog.operations().length, 0)
  await restarted.index()
  assert.ok((await restarted.read('A.md')).text.includes('[B](C.md)'))
})

test('initial import indexes links without rewriting files or retaining document bodies', async t => {
  const { service, root } = await setup(t)
  await writeFile(join(root, 'A.md'), '[B](B.md)')
  await writeFile(join(root, 'B.md'), '# B')
  const index = await service.index()
  const a = index.entries.find(note => note.path === 'A.md')!
  const b = index.entries.find(note => note.path === 'B.md')!
  assert.ok(
    (await service.identity.graph()).edges.some(
      edge => edge.sourceId === a.id && edge.targetId === b.id
    )
  )
  assert.equal(await readFile(join(root, 'A.md'), 'utf8'), '[B](B.md)')
})

test('folder moves preserve identities, internal links and incoming links as one operation', async t => {
  const { service } = await setup(t)
  const b = await service.save('folder/B.md', '[A](A.md)')
  const a = await service.save('folder/A.md', '[B](B.md) ![image](pic.png)')
  await service.save('Outside.md', '[A](folder/A.md)')
  const result = await service.rename('folder', 'Moved', true)
  assert.equal(result.complete, true)
  assert.equal((await service.read('Moved/A.md')).id, a.id)
  assert.equal((await service.read('Moved/B.md')).id, b.id)
  assert.equal(
    splitNote((await service.read('Moved/A.md')).text).body,
    '[B](B.md) ![image](pic.png)'
  )
  assert.equal(
    splitNote((await service.read('Moved/B.md')).text).body,
    '[A](A.md)'
  )
  assert.equal(
    splitNote((await service.read('Outside.md')).text).body,
    '[A](Moved/A.md)'
  )
})

test('a failed directory snapshot leaves existing presence unchanged', async t => {
  const { service, db } = await setup(t)
  const note = await service.save('folder/A.md', '# A')
  const failure = mock.method(service.repository, 'list', async () => {
    throw Object.assign(new Error('Directory disappeared during scan'), {
      code: 'ENOENT'
    })
  })
  await assert.rejects(service.index(), /Directory disappeared/)
  failure.mock.restore()
  const row = db
    .prepare('SELECT presence FROM note_catalog WHERE id = ?')
    .get(note.id!)
  assert.equal(row?.presence, 'present')
})

test('external folder rename with unique YAML IDs repairs links together', async t => {
  const { service, root } = await setup(t)
  const b = await service.save('folder/B.md', '[A](A.md)')
  const a = await service.save('folder/A.md', '[B](B.md)')
  await service.save('Outside.md', '[A](folder/A.md) [B](folder/B.md)')
  await rename(join(root, 'folder'), join(root, 'Moved'))
  await service.index()
  assert.equal((await service.read('Moved/A.md')).id, a.id)
  assert.equal((await service.read('Moved/B.md')).id, b.id)
  assert.equal(
    splitNote((await service.read('Outside.md')).text).body,
    '[A](Moved/A.md) [B](Moved/B.md)'
  )
  assert.equal(
    splitNote((await service.read('Moved/A.md')).text).body,
    '[B](B.md)'
  )
})

test('deletion renames the file with a UUID suffix, keeps its bytes and stays hidden across scans and service restart', async t => {
  const { service, root, db } = await setup(t)
  const note = await service.save(
    'folder/hidden.md',
    '---\ntags: [hidden]\n---\n# Keep me'
  )
  assert.ok(note.id)
  assert.ok(note.storageId)
  const source = await service.save('source.md', '[hidden](folder/hidden.md)')
  const bytes = await readFile(join(root, note.path))
  await service.delete(note.id, note.storageId)
  await service.delete(note.id, note.storageId)
  const deletedPath = service.identity.catalog.get(note.id)?.path ?? ''
  assert.match(deletedPath, /^folder\/hidden_deleted_[0-9a-f-]{36}\.md$/)
  assert.deepEqual(await readFile(join(root, deletedPath)), bytes)
  assert.equal(await service.identity.files.exists(note.path), false)
  for (let i = 0; i < 3; i++) {
    const index = await service.index()
    assert.ok(!index.entries.some(entry => entry.path === deletedPath))
    assert.ok(!index.issues?.some(issue => issue.noteId === note.id))
  }
  assert.equal(
    (await service.identity.descriptor(note.id, note.storageId)).note.presence,
    'deleted'
  )
  await assert.rejects(service.read(note.path), { statusCode: 404 })
  await assert.rejects(service.identity.readId(note.id, note.storageId), {
    statusCode: 404
  })
  await assert.rejects(
    service.save(note.path, 'Overwrite', note.version, note.id, note.storageId),
    { statusCode: 404 }
  )
  const replacement = await service.save(note.path, 'Replacement')
  assert.notEqual(replacement.id, note.id)
  const graph = await service.identity.graph()
  assert.ok(!graph.nodes.some(node => node.id === note.id))
  assert.ok(!graph.edges.some(edge => edge.targetId === note.id))
  assert.ok(source.id)
  const resolution = await service.identity.resolve(
    source.id,
    note.storageId,
    source.text,
    'folder/hidden.md'
  )
  assert.equal(resolution.id, note.id)
  await service.identity.close()
  const restarted = new NotesService(root, root, false, createEventBus(), db)
  t.after(() => restarted.identity.close())
  assert.ok(
    !(await restarted.index()).entries.some(entry => entry.id === note.id)
  )
  await rename(join(root, deletedPath), join(root, 'moved-hidden.md'))
  assert.ok(
    !(await restarted.index()).entries.some(
      entry => entry.path === 'moved-hidden.md'
    )
  )
  assert.equal(
    restarted.identity.catalog.get(note.id)?.deletedAt !== null,
    true
  )
})

test('soft deletion of imported Markdown without YAML does not register a new visible identity', async t => {
  const { service, root } = await setup(t)
  await writeFile(join(root, 'plain.md'), '# Plain')
  const note = await service.read('plain.md')
  assert.ok(note.id)
  assert.ok(note.storageId)
  await assert.rejects(service.delete(note.id, 'wrong-storage'), {
    statusCode: 400
  })
  await service.delete(note.id, note.storageId)
  const deletedPath = service.identity.catalog.get(note.id)?.path ?? ''
  assert.match(deletedPath, /^plain_deleted_[0-9a-f-]{36}\.md$/)
  assert.equal(await readFile(join(root, deletedPath), 'utf8'), '# Plain')
  assert.deepEqual((await service.index()).entries, [])
  await writeFile(join(root, deletedPath), '# External edit')
  assert.deepEqual((await service.index()).entries, [])
  await rm(join(root, deletedPath))
  const now = Date.now()
  const clock = mock.method(Date, 'now', () => now)
  await service.index()
  clock.mock.restore()
  const later = mock.method(Date, 'now', () => now + 3000)
  await service.index()
  later.mock.restore()
  await writeFile(join(root, deletedPath), '# Returned')
  assert.deepEqual((await service.index()).entries, [])
  assert.equal(service.identity.catalog.all().length, 1)
  assert.equal(await readFile(join(root, deletedPath), 'utf8'), '# Returned')
})

test('folder moves retain the deletion marker for hidden children and free the original name', async t => {
  const { service, root } = await setup(t)
  const hidden = await service.save('folder/hidden.md', 'Keep')
  await service.save('visible.md', 'Visible')
  assert.ok(hidden.id)
  assert.ok(hidden.storageId)
  await service.delete(hidden.id, hidden.storageId)
  await service.rename('folder', 'moved', true)
  const record = service.identity.catalog.get(hidden.id)
  assert.match(record?.path ?? '', /^moved\/hidden_deleted_[0-9a-f-]{36}\.md$/)
  assert.ok(record?.deletedAt)
  assert.ok(
    (await readFile(join(root, record?.path ?? ''), 'utf8')).includes('Keep')
  )
  assert.ok(!(await service.index()).entries.some(e => e.id === hidden.id))
  await service.rename('visible.md', 'hidden.md', false, 'moved/hidden.md')
  assert.ok((await service.read('moved/hidden.md')).text.includes('Visible'))
})

test('deleting a missing note releases its path for a new note', async t => {
  const { service, root } = await setup(t)
  const note = await service.save('a.md', '# A')
  assert.ok(note.id)
  assert.ok(note.storageId)
  await rm(join(root, 'a.md'))
  const now = Date.now()
  const first = mock.method(Date, 'now', () => now)
  await service.index()
  first.mock.restore()
  const later = mock.method(Date, 'now', () => now + 3000)
  await service.index()
  later.mock.restore()
  assert.equal(
    (await service.identity.descriptor(note.id, note.storageId)).note.presence,
    'missing'
  )
  await service.delete(note.id, note.storageId)
  assert.match(
    service.identity.catalog.get(note.id)?.path ?? '',
    /^a_deleted_[0-9a-f-]{36}\.md$/
  )
  const created = await service.save('a.md', '# New')
  assert.notEqual(created.id, note.id)
  assert.equal((await service.read('a.md')).text.includes('# New'), true)
})

test('folder deletion confirms current contents, archives all files and releases old paths', async t => {
  const { service, root } = await setup(t)
  const note = await service.save('a/n.md', '# Note')
  const old = await service.save('a/old.md', '# Deleted before folder')
  const index = await service.index()
  await service.delete(old.id!, index.storageId!)
  await mkdir(join(root, 'a/empty'))
  await writeFile(join(root, 'a/.hidden'), 'hidden')
  await writeFile(join(root, 'a/data.bin'), 'data')
  const first = await service.deleteFolder('a', index.storageId!)
  assert.equal(first.status, 'confirmation-required')
  assert.equal(first.count, 1)
  assert.ok((await lstat(join(root, 'a'))).isDirectory())
  const done = await service.deleteFolder('a', index.storageId!, first.revision)
  assert.equal(done.status, 'deleted')
  const archive = (await readdir(root)).find(name =>
    name.startsWith('.githuman-deleted-')
  )!
  assert.ok(archive)
  assert.equal(await readFile(join(root, archive, '.hidden'), 'utf8'), 'hidden')
  assert.equal(await readFile(join(root, archive, 'data.bin'), 'utf8'), 'data')
  assert.ok((await lstat(join(root, archive, 'empty'))).isDirectory())
  assert.ok(
    (await readFile(join(root, archive, 'n.md'), 'utf8')).includes('# Note')
  )
  assert.equal(
    (await service.index()).entries.some(
      entry => entry.path === 'a' || entry.path.includes(archive)
    ),
    false
  )
  assert.equal(
    (await service.identity.descriptor(note.id!, index.storageId!)).note
      .presence,
    'deleted'
  )
  const replacement = await service.save('a/n.md', '# Replacement')
  assert.notEqual(replacement.id, note.id)
  await service.save('a/old.md', '# New')
  await assert.rejects(service.read(archive + '/n.md'), { statusCode: 404 })
})

test('folder deletion rechecks versions and folder identity even when note count is unchanged', async t => {
  const { service, root } = await setup(t)
  const note = await service.save('a/n.md', '# One')
  const { storageId } = await service.index()
  const first = await service.deleteFolder('a', storageId!)
  await service.save('a/n.md', '# Changed', note.version)
  const changed = await service.deleteFolder('a', storageId!, first.revision)
  assert.equal(changed.status, 'confirmation-required')
  assert.equal(changed.count, 1)
  assert.notEqual(changed.revision, first.revision)
  await rename(join(root, 'a'), join(root, 'previous'))
  await mkdir(join(root, 'a'))
  const empty = await service.deleteFolder('a', storageId!, changed.revision)
  assert.equal(empty.status, 'confirmation-required')
  assert.equal(empty.count, 0)
  assert.equal(
    (await service.deleteFolder('a', storageId!, empty.revision)).status,
    'deleted'
  )
})

test('empty folders archive after one confirmation and preserve nested symlinks without following them', async t => {
  const { service, root } = await setup(t)
  await mkdir(join(root, 'empty'))
  await writeFile(join(root, 'outside.txt'), 'outside')
  await symlink(join(root, 'outside.txt'), join(root, 'empty/link'))
  const { storageId } = await service.index()
  assert.equal(
    (await service.deleteFolder('empty', storageId!)).status,
    'deleted'
  )
  assert.equal(await readFile(join(root, 'outside.txt'), 'utf8'), 'outside')
  const archive = (await readdir(root)).find(name =>
    name.startsWith('.githuman-deleted-')
  )!
  assert.ok((await lstat(join(root, archive, 'link'))).isSymbolicLink())
})

test('folder archive rejects root, reserved assets, traversal, symlink targets and wrong storage', async t => {
  const { service, root } = await setup(t)
  await mkdir(join(root, 'a'))
  await mkdir(join(root, 'assets'))
  await symlink(join(root, 'a'), join(root, 'alias'))
  const { storageId } = await service.index()
  for (const path of ['', '.', '../a', 'assets', 'assets/child', 'alias']) {
    await assert.rejects(service.deleteFolder(path, storageId!), {
      statusCode: 400
    })
  }
  await assert.rejects(service.deleteFolder('a', 'another-storage'), {
    statusCode: 400
  })
})

test('folder archive recovers after disk move before catalog commit and leaves a new source untouched', async t => {
  const { service, root } = await setup(t)
  const note = await service.save('a/n.md', '# Original')
  const { storageId } = await service.index()
  const first = await service.deleteFolder('a', storageId!)
  const put = mock.method(service.identity.catalog, 'put', () => {
    throw new Error('Simulated catalog failure')
  })
  await assert.rejects(
    service.deleteFolder('a', storageId!, first.revision),
    /Simulated/
  )
  put.mock.restore()
  assert.equal(service.identity.catalog.operations().length, 1)
  await mkdir(join(root, 'a'))
  await writeFile(join(root, 'a/new.md'), '# New source')
  await service.index()
  assert.equal(service.identity.catalog.operations().length, 0)
  assert.equal(
    (await service.identity.descriptor(note.id!, storageId!)).note.presence,
    'deleted'
  )
  assert.equal(await readFile(join(root, 'a/new.md'), 'utf8'), '# New source')
  await service.identity.operations.recover()
  assert.equal(await readFile(join(root, 'a/new.md'), 'utf8'), '# New source')
})

test('folder archive blocks unfinished rewrites that still need the subtree', async t => {
  const { service } = await setup(t)
  const note = await service.save('a/n.md', '# N')
  const { storageId } = await service.index()
  const operation = {
    id: '00000000-0000-4000-8000-000000000221',
    source: '',
    target: '',
    folder: false,
    moved: true,
    committed: true,
    moves: [],
    writes: [
      {
        id: note.id!,
        path: 'a/n.md',
        before: 'different',
        after: 'other',
        done: false
      }
    ]
  }
  service.identity.catalog.operation(operation)
  await assert.rejects(service.deleteFolder('a', storageId!), {
    statusCode: 409
  })
})

test('unrecoverable deletion blocks synchronization before a reused path can change the old identity', async t => {
  const { service, root } = await setup(t)
  const note = await service.save('a/n.md', '# Original')
  const { storageId } = await service.index()
  const first = await service.deleteFolder('a', storageId!)
  const put = mock.method(service.identity.catalog, 'put', () => {
    throw new Error('Simulated commit failure')
  })
  await assert.rejects(
    service.deleteFolder('a', storageId!, first.revision),
    /Simulated/
  )
  put.mock.restore()
  const previous = service.identity.catalog.get(note.id!)
  const archive = (await readdir(root)).find(name =>
    name.startsWith('.githuman-deleted-')
  )!
  await rename(join(root, archive), join(root, '.saved-archive'))
  await mkdir(join(root, archive))
  await mkdir(join(root, 'a'))
  await writeFile(join(root, 'a/n.md'), '# New occupant')
  await assert.rejects(service.index(), { statusCode: 409 })
  assert.deepEqual(service.identity.catalog.get(note.id!), previous)
  await rm(join(root, archive), { recursive: true })
  await rename(join(root, '.saved-archive'), join(root, archive))
  await service.index()
  const fresh = await service.read('a/n.md')
  assert.notEqual(fresh.id, note.id)
  assert.equal(
    (await service.identity.descriptor(note.id!, storageId!)).note.presence,
    'deleted'
  )
})

test('folder deletion observes writer ownership and survives service restart with its pending intent', async t => {
  const { service, root, db } = await setup(t)
  await service.save('a/n.md', '# Original')
  const { storageId } = await service.index()
  const first = await service.deleteFolder('a', storageId!)
  const owner = mock.method(
    service.identity.writer,
    'assertOwner',
    async () => {
      throw new Error('Lost writer')
    }
  )
  await assert.rejects(
    service.deleteFolder('a', storageId!, first.revision),
    /Lost writer/
  )
  owner.mock.restore()
  assert.ok((await lstat(join(root, 'a'))).isDirectory())
  const put = mock.method(service.identity.catalog, 'put', () => {
    throw new Error('Simulated commit failure')
  })
  await assert.rejects(
    service.deleteFolder('a', storageId!, first.revision),
    /Simulated/
  )
  put.mock.restore()
  await service.identity.close()
  const restarted = new NotesService(root, root, false, createEventBus(), db)
  try {
    assert.deepEqual((await restarted.index()).entries, [])
    assert.equal(restarted.identity.catalog.operations().length, 0)
  } finally {
    await restarted.identity.close()
  }
})

test('rename from a folder chooser rejects a disappeared parent without creating it', async t => {
  const { service } = await setup(t)
  const note = await service.save('n.md', '# N')
  const { revision } = await service.index()
  await assert.rejects(
    service.rename('n.md', 'n.md', false, 'gone/n.md', note.id, revision, true),
    { statusCode: 409 }
  )
  assert.equal((await service.read('n.md')).id, note.id)
  assert.ok(
    !(await service.index()).entries.some(entry => entry.path === 'gone')
  )
})

test('group move preserves mixed entries and rewrites references between them', async t => {
  const { service } = await setup(t)
  const a = await service.save('a.md', '[B](folder/b.md)')
  await service.save('folder/b.md', '[A](../a.md)')
  await service.folder('target')
  const index = await service.index()
  const result = await service.moveItems({
    storageId: index.storageId!,
    items: [
      { path: 'a.md', folder: false, id: a.id! },
      { path: 'folder', folder: true }
    ],
    target: 'target'
  })
  assert.equal(result.status, 'applied')
  assert.equal((await service.read('target/a.md')).id, a.id)
  assert.match(
    (await service.read('target/a.md')).text,
    /\[B\]\(folder\/b.md\)/
  )
  assert.match(
    (await service.read('target/folder/b.md')).text,
    /\[A\]\(\.\.\/a.md\)/
  )
})

test('group move validates every destination before moving any source', async t => {
  const { service } = await setup(t)
  const a = await service.save('a.md', '# A')
  const b = await service.save('b.md', '# B')
  await service.save('target/b.md', '# Occupied')
  const index = await service.index()
  const result = await service.moveItems({
    storageId: index.storageId!,
    items: [
      { path: 'a.md', folder: false, id: a.id! },
      { path: 'b.md', folder: false, id: b.id! }
    ],
    target: 'target'
  })
  assert.equal(result.status, 'conflict')
  assert.deepEqual(result.conflicts, [{ path: 'b.md', reason: 'exists' }])
  assert.equal((await service.read('a.md')).id, a.id)
  assert.equal((await service.read('b.md')).id, b.id)
})

test('group deletion confirms folder contents and journals notes with folders', async t => {
  const { service, root } = await setup(t)
  const a = await service.save('a.md', '# A')
  const b = await service.save('folder/b.md', '# B')
  const index = await service.index()
  const body = {
    storageId: index.storageId!,
    items: [
      { path: 'a.md', folder: false, id: a.id! },
      { path: 'folder', folder: true }
    ]
  }
  const preview = await service.deleteItems(body)
  assert.equal(preview.status, 'confirmation-required')
  assert.equal(preview.count, 1)
  assert.equal((await service.read('a.md')).id, a.id)
  const result = await service.deleteItems({
    ...body,
    confirmedRevision: preview.revision!
  })
  assert.equal(result.status, 'deleted')
  assert.equal((await service.index()).entries.length, 0)
  assert.ok(service.identity.catalog.get(a.id!)!.deletedAt)
  assert.ok(service.identity.catalog.get(b.id!)!.deletedAt)
  assert.ok((await readdir(root)).some(path => path.includes('_deleted_')))
  assert.equal(service.identity.catalog.operations().length, 0)
})

test('a stale group deletion confirmation does not delete any entry', async t => {
  const { service } = await setup(t)
  const a = await service.save('a.md', '# A')
  const b = await service.save('folder/b.md', '# B')
  const index = await service.index()
  const body = {
    storageId: index.storageId!,
    items: [
      { path: 'a.md', folder: false, id: a.id! },
      { path: 'folder', folder: true }
    ]
  }
  const preview = await service.deleteItems(body)
  await service.save('folder/b.md', '# Changed', b.version)
  const result = await service.deleteItems({
    ...body,
    confirmedRevision: preview.revision!
  })
  assert.equal(result.status, 'confirmation-required')
  assert.notEqual(result.revision, preview.revision)
  assert.equal((await service.read('a.md')).id, a.id)
})
