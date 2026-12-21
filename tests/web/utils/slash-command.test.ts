import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  commandInsertText,
  filterCommands,
  findSlashTrigger,
  isExactCommand
} from '@/utils/slash-command'

const commands = [
  { name: 'review', description: 'Review the changes' },
  { name: 'usage', description: 'Show usage' },
  { name: 'init', description: 'Create a usage guide' },
  { name: 'Reuse', description: 'x' }
]

test('a slash at the start of the message opens a command', () => {
  assert.deepEqual(findSlashTrigger('/'), { query: '' })
  assert.deepEqual(findSlashTrigger('/us'), { query: 'us' })
  assert.deepEqual(findSlashTrigger('  /us'), { query: 'us' })
  assert.deepEqual(findSlashTrigger('\n/us'), { query: 'us' })
  assert.deepEqual(findSlashTrigger('\u00a0/us'), { query: 'us' })
})

test('a slash anywhere else is not a command', () => {
  for (const text of ['', 'a /b', '/etc/x', '/a b', '/@x', 'x', '/usage @f']) {
    assert.equal(findSlashTrigger(text), null, text)
  }
})

test('filterCommands ranks name prefix, name part and description, without case', () => {
  assert.deepEqual(
    filterCommands(commands, 'RE', 10).map(c => c.name),
    ['review', 'Reuse', 'init']
  )
  assert.deepEqual(
    filterCommands(commands, 'us', 10).map(c => c.name),
    ['usage', 'Reuse', 'init']
  )
  assert.deepEqual(filterCommands(commands, 'zzz', 10), [])
  assert.equal(filterCommands(commands, '', 2).length, 2)
})

test('isExactCommand tells a typed-out name from a prefix', () => {
  assert.equal(isExactCommand(commands, 'usage'), true)
  assert.equal(isExactCommand(commands, 'USAGE'), false)
  assert.equal(isExactCommand(commands, 'usag'), false)
  assert.equal(isExactCommand(commands, ''), false)
})

test('the insert text is the name with a blank for the arguments', () => {
  assert.equal(commandInsertText({ name: 'usage', description: '' }), '/usage ')
})
