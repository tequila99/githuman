import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatNameForTaskChange } from '@/utils/chat-task-name'

const task = (id: string, title: string) => ({ id, title })
const base = { currentName: 'Claude', presetTitle: 'Claude', taken: [] }

test('a new or another task gives a question with its title', () => {
  assert.deepEqual(
    chatNameForTaskChange({
      ...base,
      previous: null,
      next: task('a', ' Fix login ')
    }),
    { action: 'ask', name: 'Fix login' }
  )
  assert.deepEqual(
    chatNameForTaskChange({
      ...base,
      currentName: 'Fix login',
      previous: task('a', 'Fix login'),
      next: task('b', 'Add menu')
    }),
    { action: 'ask', name: 'Add menu' }
  )
  // A long title is cut to the name limit.
  assert.deepEqual(
    chatNameForTaskChange({
      ...base,
      previous: null,
      next: task('a', 'x'.repeat(80))
    }),
    { action: 'ask', name: 'x'.repeat(60) }
  )
})

test('no question when the task is the same or the chat already has its name', () => {
  assert.equal(
    chatNameForTaskChange({
      ...base,
      previous: task('a', 'A'),
      next: task('a', 'A renamed')
    }),
    null
  )
  assert.equal(
    chatNameForTaskChange({
      ...base,
      currentName: 'fix login (1)',
      previous: null,
      next: task('a', 'Fix login')
    }),
    null
  )
})

test('a removed task gives the service name back only when the chat has its name', () => {
  assert.deepEqual(
    chatNameForTaskChange({
      ...base,
      currentName: ' fix LOGIN ',
      previous: task('a', 'Fix login'),
      next: null,
      taken: ['Claude']
    }),
    { action: 'reset', name: 'Claude (1)' }
  )
  assert.deepEqual(
    chatNameForTaskChange({
      ...base,
      currentName: 'Fix login (2)',
      previous: task('a', 'Fix login'),
      next: null
    }),
    { action: 'reset', name: 'Claude' }
  )
  assert.equal(
    chatNameForTaskChange({
      ...base,
      currentName: 'My own name',
      previous: task('a', 'Fix login'),
      next: null
    }),
    null
  )
  assert.equal(
    chatNameForTaskChange({ ...base, previous: null, next: null }),
    null
  )
})
