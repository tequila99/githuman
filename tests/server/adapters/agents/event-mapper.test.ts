import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  extractToolContent,
  mapAvailableCommands,
  mapSessionUpdate
} from '../../../../src/server/adapters/agents/event-mapper.ts'

const BIG = 'x'.repeat(30_000)

test('a diff within the cap is passed on unchanged', () => {
  const { diffs } = extractToolContent([
    { type: 'diff', path: 'a.txt', oldText: null, newText: 'hi' }
  ])
  assert.deepEqual(diffs, [{ path: 'a.txt', oldText: null, newText: 'hi' }])
})

test('a larger diff is cut and marked as cut', () => {
  const { diffs } = extractToolContent(
    [{ type: 'diff', path: 'a.txt', oldText: BIG, newText: BIG }],
    1_000
  )
  assert.equal(diffs[0]?.newText.length, 1_000)
  assert.equal(diffs[0]?.oldText?.length, 1_000)
  assert.equal(diffs[0]?.truncated, true)
})

test('slash commands lose the slash and bad names, duplicates and control characters', () => {
  const commands = mapAvailableCommands([
    { name: '/usage', description: 'Show\u0000 usage' },
    { name: 'usage', description: 'duplicate' },
    { name: 'a b', description: 'space' },
    { name: 'a/b', description: 'slash' },
    { name: 'a@b', description: 'at' },
    { name: '', description: 'empty' },
    { name: '/', description: 'only slash' },
    { name: 'x'.repeat(65), description: 'long name' },
    { name: 'review', description: 'd', input: { hint: 'path\n' } },
    { name: 'null-input', description: 'd', input: null },
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an input variant without a hint
    { name: 'no-hint', description: 'd', input: {} as { hint: string } }
  ])
  assert.deepEqual(commands, [
    { name: 'usage', description: 'Show  usage' },
    { name: 'review', description: 'd', hint: 'path' },
    { name: 'null-input', description: 'd' },
    { name: 'no-hint', description: 'd' }
  ])
})

test('slash command texts and the list are capped', () => {
  const [command] = mapAvailableCommands([
    {
      name: 'a',
      description: 'd'.repeat(1_000),
      input: { hint: 'h'.repeat(1_000) }
    }
  ])
  assert.equal(command?.description.length, 300)
  assert.equal(command?.hint?.length, 120)
  const many = Array.from({ length: 500 }, (_, i) => ({
    name: `c${i}`,
    description: ''
  }))
  assert.equal(mapAvailableCommands(many).length, 400)
  assert.deepEqual(mapAvailableCommands(null), [])
})

test('available_commands_update becomes a commands event', () => {
  assert.deepEqual(
    mapSessionUpdate({
      sessionUpdate: 'available_commands_update',
      availableCommands: [{ name: 'init', description: 'Init' }]
    }),
    { type: 'commands', commands: [{ name: 'init', description: 'Init' }] }
  )
})
