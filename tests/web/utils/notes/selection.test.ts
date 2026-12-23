import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  EMPTY_SELECTION,
  rangeSelection,
  reconcileSelection,
  selectAll,
  selectionAfterClick,
  selectionBatchItems,
  selectionItem,
  selectionLevel,
  setAnchor,
  toggleSelection,
  type NotesSelectionItem
} from '@/utils/notes/selection'

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const entries = [
  { path: 'a/f1', folder: true, tags: [], error: null },
  { path: 'a/f2', folder: true, tags: [], error: null },
  { path: 'a/b.md', folder: false, id: id(2), tags: [], error: null },
  { path: 'a/c.md', folder: false, id: id(3), tags: [], error: null },
  { path: 'a/d.md', folder: false, id: id(4), tags: [], error: null },
  { path: 'other/x.md', folder: false, id: id(9), tags: [], error: null }
]
const level = selectionLevel(entries, 'a')
const item = (path: string): NotesSelectionItem => {
  const found = level.find(entry => entry.path === path)
  assert.ok(found, path + ' is on the level')
  return found
}
const paths = (items: NotesSelectionItem[]) => items.map(entry => entry.path)
const plain = { ctrlKey: false, metaKey: false, shiftKey: false }
const ctrl = { ...plain, ctrlKey: true }
const shift = { ...plain, shiftKey: true }
const both = { ...ctrl, shiftKey: true }

test('the level lists folders first and keeps note ids', () => {
  assert.deepEqual(paths(level), ['a/f1', 'a/f2', 'a/b.md', 'a/c.md', 'a/d.md'])
  assert.equal(item('a/b.md').id, id(2))
  assert.equal(item('a/f1').id, undefined)
})

test('a plain click selects one item and makes it the anchor', () => {
  const next = selectionAfterClick(
    EMPTY_SELECTION,
    item('a/c.md'),
    level,
    plain
  )
  assert.deepEqual(paths(next.items), ['a/c.md'])
  assert.equal(next.anchor?.path, 'a/c.md')
  assert.equal(next.folder, 'a')
})

test('Ctrl+click toggles items in level order', () => {
  let next = selectionAfterClick(EMPTY_SELECTION, item('a/d.md'), level, ctrl)
  next = selectionAfterClick(next, item('a/f2'), level, ctrl)
  assert.deepEqual(paths(next.items), ['a/f2', 'a/d.md'])
  next = selectionAfterClick(next, item('a/d.md'), level, ctrl)
  assert.deepEqual(paths(next.items), ['a/f2'])
})

test('Shift+click replaces the selection with the anchor range in both directions', () => {
  const start = setAnchor(item('a/b.md'))
  assert.deepEqual(
    paths(rangeSelection(start, item('a/d.md'), level, false).items),
    ['a/b.md', 'a/c.md', 'a/d.md']
  )
  const up = selectionAfterClick(start, item('a/f1'), level, shift)
  assert.deepEqual(paths(up.items), ['a/f1', 'a/f2', 'a/b.md'])
  assert.equal(up.anchor?.path, 'a/b.md')
})

test('Ctrl+Shift+click adds the range and keeps the earlier items', () => {
  let next = selectionAfterClick(EMPTY_SELECTION, item('a/d.md'), level, ctrl)
  next = selectionAfterClick(next, item('a/b.md'), level, both)
  assert.deepEqual(paths(next.items), ['a/b.md', 'a/c.md', 'a/d.md'])
})

test('Shift+click without an anchor selects the clicked item', () => {
  const next = selectionAfterClick(
    EMPTY_SELECTION,
    item('a/c.md'),
    level,
    shift
  )
  assert.deepEqual(paths(next.items), ['a/c.md'])
  assert.equal(next.anchor?.path, 'a/c.md')
})

test('an item of another folder starts a new selection', () => {
  const start = setAnchor(item('a/b.md'))
  const other = selectionItem(entries[5]!)
  const next = toggleSelection(start, other, selectionLevel(entries, 'other'))
  assert.deepEqual(paths(next.items), ['other/x.md'])
  assert.equal(next.folder, 'other')
})

test('Ctrl+A selects folders and notes of the level', () => {
  assert.equal(paths(selectAll('a', level).items).length, 5)
  assert.equal(selectAll('a', level).anchor?.path, 'a/f1')
})

test('reconcile follows a renamed note, drops a missing folder and clears the anchor', () => {
  const all = selectAll('a', level)
  const moved = entries
    .filter(entry => entry.path !== 'a/f2' && entry.path !== 'a/b.md')
    .concat({ ...entries[2]!, path: 'a/renamed.md' })
  const next = reconcileSelection(all, moved)
  assert.deepEqual(paths(next.items), [
    'a/f1',
    'a/renamed.md',
    'a/c.md',
    'a/d.md'
  ])
  assert.equal(reconcileSelection(setAnchor(item('a/f2')), moved).anchor, null)
  assert.equal(reconcileSelection(all, []).items.length, 0)
})

test('batch items carry ids for notes only', () => {
  const items = selectionBatchItems(selectAll('a', level), entries)
  assert.deepEqual(items[0], { path: 'a/f1', folder: true })
  assert.equal(items[2]?.id, id(2))
})

test('setAnchor and an empty selection do not share state', () => {
  const next = setAnchor(item('a/b.md'))
  assert.notEqual(next, EMPTY_SELECTION)
  assert.equal(EMPTY_SELECTION.items.length, 0)
})

test('a deselected anchor still starts the next Shift range', () => {
  const siblings = [
    { path: 'a.md', folder: false },
    { path: 'b.md', folder: false },
    { path: 'c.md', folder: false }
  ]
  let selection = setAnchor(siblings[0]!)
  selection = toggleSelection(selection, siblings[0]!, siblings)
  selection = rangeSelection(selection, siblings[2]!, siblings, false)
  assert.deepEqual(
    selection.items.map(entry => entry.path),
    ['a.md', 'b.md', 'c.md']
  )
})

test('index reconciliation never combines entries from different parents', () => {
  const selected = selectAll('a', level)
  const moved = entries.map(entry =>
    entry.path === 'a/b.md' ? { ...entry, path: 'elsewhere/b.md' } : entry
  )
  const reconciled = reconcileSelection(selected, moved)
  assert.ok(reconciled.items.every(entry => entry.path.startsWith('a/')))
  assert.equal(reconciled.folder, 'a')
})
