import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  noteActionTarget,
  noteFolderOptions,
  selectionOwnsAction
} from '@/utils/notes/entry-actions'
import type { NoteEntry } from '../../../../src/shared/notes/types.ts'

const entries: NoteEntry[] = [
  { path: 'a', folder: true, tags: [], error: null },
  { path: 'a/child', folder: true, tags: [], error: null },
  { path: 'other', folder: true, tags: [], error: null },
  { path: 'a/n.md', folder: false, tags: [], error: null, presence: 'present' },
  {
    path: 'missing.md',
    folder: false,
    tags: [],
    error: null,
    presence: 'missing'
  }
]

test('move destinations exclude the current parent, self and descendants', () => {
  const folder = noteFolderOptions(entries, 'a', true, 'Root')
  assert.deepEqual(
    folder.filter(option => !option.disable).map(option => option.value),
    ['other']
  )
  const note = noteFolderOptions(entries, 'a/n.md', false, 'Root')
  assert.equal(note.find(option => option.value === 'a')?.disable, true)
  assert.equal(note[0]?.disable, false)
  assert.equal(note[0]?.label, 'Root')
})

test('keyboard target uses open folder and rejects root, missing and stale selection', () => {
  assert.equal(noteActionTarget(entries, 'a', 'a/n.md')?.path, 'a')
  assert.equal(noteActionTarget(entries, null, 'a/n.md')?.path, 'a/n.md')
  for (const [folder, selected] of [
    ['', 'a/n.md'],
    ['gone', 'a/n.md'],
    [null, 'missing.md'],
    [null, 'gone.md']
  ] as const) {
    assert.equal(noteActionTarget(entries, folder, selected), null)
  }
})

test('keyboard target prefers the focused entry over the open folder', () => {
  assert.equal(
    noteActionTarget(entries, 'a', '', { path: 'a/n.md', folder: false })?.path,
    'a/n.md'
  )
  assert.equal(
    noteActionTarget(entries, 'a', '', { path: 'other', folder: true })?.path,
    'other'
  )
  assert.equal(
    noteActionTarget(entries, 'a', '', { path: 'missing.md', folder: false }),
    null
  )
})

// Only the path `a` belongs to the selection in these tests.
const has = (path: string) => path === 'a'

test('a multi-selection owns the action without focus or with a selected focus', () => {
  assert.equal(selectionOwnsAction(2, null, has), true)
  assert.equal(selectionOwnsAction(2, { path: 'a', folder: false }, has), true)
})

test('a focused entry outside the selection keeps the action', () => {
  assert.equal(selectionOwnsAction(2, { path: 'b', folder: false }, has), false)
})

test('a single selected entry does not own the action', () => {
  assert.equal(
    selectionOwnsAction(1, null, () => true),
    false
  )
})
