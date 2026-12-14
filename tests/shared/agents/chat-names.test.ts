import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isTaskChatName,
  sameChatName,
  taskChatName,
  uniqueChatName
} from '../../../src/shared/agents/chat-names.ts'

test('a free name is kept as it is (trimmed)', () => {
  assert.equal(uniqueChatName('Claude', []), 'Claude')
  assert.equal(uniqueChatName('  Claude  ', ['Cursor']), 'Claude')
})

test('a taken name gets the first free number: (1), (2), …', () => {
  assert.equal(uniqueChatName('Claude', ['Claude']), 'Claude (1)')
  assert.equal(uniqueChatName('Claude', ['Claude', 'Claude (1)']), 'Claude (2)')
  assert.equal(
    uniqueChatName('Claude', ['Claude', 'Claude (2)']),
    'Claude (1)',
    'a gap is filled'
  )
})

test('case and blanks around a name do not make it a different one', () => {
  assert.equal(uniqueChatName('claude', [' Claude ']), 'claude (1)')
})

test('two names are the same without regard to case and blanks', () => {
  assert.equal(sameChatName(' Fix Login ', 'fix login'), true)
  assert.equal(sameChatName('Fix', 'Fix (1)'), false)
})

test('a task title gives a trimmed name of at most 60 characters', () => {
  assert.equal(taskChatName('  Task  '), 'Task')
  assert.equal(taskChatName('x'.repeat(70)), 'x'.repeat(60))
  // A blank at the cut is not kept.
  assert.equal(taskChatName(`${'x'.repeat(59)} tail`), 'x'.repeat(59))
})

test('a name from a task title matches with a uniqueness suffix or after the cut', () => {
  assert.equal(isTaskChatName('fix login', 'Fix Login'), true)
  assert.equal(isTaskChatName('Fix Login (2)', 'Fix Login'), true)
  assert.equal(isTaskChatName('Fix Login 2', 'Fix Login'), false)
  assert.equal(isTaskChatName('Fix Login (x)', 'Fix Login'), false)
  assert.equal(isTaskChatName('Other', 'Fix Login'), false)
  assert.equal(isTaskChatName('x'.repeat(60), 'x'.repeat(70)), true)
  assert.equal(isTaskChatName('', '  '), false)
})
