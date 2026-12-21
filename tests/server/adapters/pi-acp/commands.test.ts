import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mapPiCommands } from '../../../../src/server/adapters/pi-acp/commands.ts'

test('pi commands of every source become ACP commands', () => {
  assert.deepEqual(
    mapPiCommands({
      commands: [
        { name: 'session-name', description: 'Set name', source: 'extension' },
        { name: 'fix-tests', source: 'prompt', path: '/p.md' },
        { name: 'skill:search', description: 'Web search', source: 'skill' }
      ]
    }),
    [
      { name: 'session-name', description: 'Set name' },
      { name: 'fix-tests', description: '' },
      { name: 'skill:search', description: 'Web search' }
    ]
  )
})

test('malformed pi command data gives no commands', () => {
  assert.deepEqual(mapPiCommands({}), [])
  assert.deepEqual(mapPiCommands({ commands: 'x' }), [])
  assert.deepEqual(
    mapPiCommands({ commands: [null, 1, {}, { name: '' }, { name: 5 }] }),
    []
  )
})
