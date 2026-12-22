import assert from 'node:assert/strict'
import { test } from 'node:test'
import { notesBatchProblem } from '../../../src/shared/notes/batch.ts'

const note = (path: string) => ({
  path,
  folder: false,
  id: '11111111-1111-4111-8111-111111111111'
})
const folder = (path: string) => ({ path, folder: true })

test('a group of one folder passes', () => {
  assert.equal(notesBatchProblem([note('a/b.md'), folder('a/c')]), null)
})

test('an empty group and a repeated entry fail', () => {
  assert.ok(notesBatchProblem([]))
  assert.ok(notesBatchProblem([note('a.md'), note('a.md')]))
})

test('entries of different folders fail', () => {
  assert.ok(notesBatchProblem([note('a.md'), note('b/c.md')]))
})

test('a note needs an id and a folder must not have one', () => {
  assert.ok(notesBatchProblem([{ path: 'a.md', folder: false }]))
  assert.ok(notesBatchProblem([{ ...folder('a'), id: note('a.md').id }]))
})

test('batch identities reject invalid UUID versions and variants', () => {
  for (const id of [
    '11111111-1111-0111-8111-111111111111',
    '11111111-1111-4111-7111-111111111111',
    '11111111-1111-4111-8111-111111111111\n'
  ]) {
    assert.equal(
      notesBatchProblem([{ ...note('a.md'), id }]),
      'Invalid entry identity.'
    )
  }
})
