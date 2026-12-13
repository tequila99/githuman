import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseNoteDrag,
  noteDropTarget,
  type NoteDragPayload
} from '@/utils/notes/drag-drop'
import type { NoteEntry } from '../../../../src/shared/notes/types.ts'

const entries: NoteEntry[] = [
  { path: 'a', folder: true, tags: [], error: null },
  { path: 'b', folder: true, tags: [], error: null },
  { path: 'a/sub', folder: true, tags: [], error: null },
  { path: 'ab', folder: true, tags: [], error: null },
  { id: 'note', path: 'a/My note.md', folder: false, tags: [], error: null }
]
const payload: NoteDragPayload = {
  kind: 'note',
  id: 'note',
  storageId: 'storage'
}

test('note drops resolve current identity and preserve the name for folders and root', () => {
  assert.deepEqual(noteDropTarget(payload, 'storage', entries, 'b'), {
    path: 'a/My note.md',
    target: 'b/My note.md'
  })
  assert.deepEqual(noteDropTarget(payload, 'storage', entries, ''), {
    path: 'a/My note.md',
    target: 'My note.md'
  })
  assert.equal(noteDropTarget(payload, 'storage', entries, 'a'), null)
  assert.equal(noteDropTarget(payload, 'other', entries, 'b'), null)
  assert.equal(noteDropTarget(payload, 'storage', entries, 'missing'), null)
  assert.equal(
    noteDropTarget({ ...payload, id: 'missing' }, 'storage', entries, 'b'),
    null
  )
})

test('only well-formed note payloads can be dropped', () => {
  assert.deepEqual(parseNoteDrag(JSON.stringify(payload)), payload)
  for (const value of [
    'not json',
    '{}',
    'null',
    '1',
    '[]',
    '{"noteId":"id","storageId":1}',
    '{"noteId":"","storageId":"s"}'
  ]) {
    assert.equal(parseNoteDrag(value), null)
  }
})

test('folders move between folders and to root but never into their subtree', () => {
  const folder: NoteDragPayload = {
    kind: 'folder',
    path: 'a/sub',
    storageId: 'storage'
  }
  assert.deepEqual(noteDropTarget(folder, 'storage', entries, 'b'), {
    path: 'a/sub',
    target: 'b/sub'
  })
  assert.deepEqual(noteDropTarget(folder, 'storage', entries, ''), {
    path: 'a/sub',
    target: 'sub'
  })
  assert.equal(noteDropTarget(folder, 'storage', entries, 'a'), null)
  const top: NoteDragPayload = { ...folder, path: 'a' }
  for (const target of ['', 'a', 'a/sub']) {
    assert.equal(noteDropTarget(top, 'storage', entries, target), null)
  }
  assert.deepEqual(noteDropTarget(top, 'storage', entries, 'ab'), {
    path: 'a',
    target: 'ab/a'
  })
  assert.equal(noteDropTarget(folder, 'other', entries, 'b'), null)
  assert.equal(noteDropTarget(folder, undefined, entries, 'b'), null)
  assert.equal(noteDropTarget(folder, 'storage', entries, 'missing'), null)
  assert.equal(
    noteDropTarget({ ...folder, path: 'missing' }, 'storage', entries, 'b'),
    null
  )
  assert.equal(
    noteDropTarget(
      { ...folder, path: 'a/My note.md' },
      'storage',
      entries,
      'b'
    ),
    null
  )
  assert.equal(noteDropTarget(folder, 'storage', entries, 'a/My note.md'), null)
})

test('folder payloads require a kind, path and storage identity', () => {
  const folder = { kind: 'folder', path: 'a', storageId: 'storage' }
  assert.deepEqual(parseNoteDrag(JSON.stringify(folder)), folder)
  for (const data of [
    { ...folder, kind: 'file' },
    { ...folder, path: '' },
    { ...folder, path: 1 },
    { ...folder, storageId: '' },
    { kind: 'folder', id: 'a', storageId: 'storage' },
    { kind: 'note', path: 'a', storageId: 'storage' },
    { kind: 'note', id: '', storageId: 'storage' },
    { kind: 'note', id: 1, storageId: 'storage' },
    { noteId: 'note', storageId: 'storage' }
  ]) {
    assert.equal(parseNoteDrag(JSON.stringify(data)), null)
  }
})

test('name conflicts are sent to the server instead of being silently rejected', () => {
  const occupied: NoteEntry[] = [
    ...entries,
    { path: 'b/a', folder: true, tags: [], error: null }
  ]
  assert.deepEqual(
    noteDropTarget(
      { kind: 'folder', path: 'a', storageId: 'storage' },
      'storage',
      occupied,
      'b'
    ),
    { path: 'a', target: 'b/a' }
  )
})
