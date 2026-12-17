import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AgentConfigOption } from '@/api/types'
import { selectValueName, splitComposerOptions } from '@/utils/agent-config'

function select(
  id: string,
  category: string | undefined,
  currentValue = 'a'
): AgentConfigOption {
  return {
    id,
    name: id,
    ...(category === undefined ? {} : { category }),
    type: 'select',
    currentValue,
    options: [
      { value: 'a', name: 'Alpha' },
      { value: 'b', name: 'Beta' }
    ]
  }
}

test('the composer row keeps the model and the level, the menu starts with the mode', () => {
  const fast: AgentConfigOption = {
    id: 'fast',
    name: 'Fast',
    type: 'boolean',
    currentValue: false
  }
  const sandbox = select('sandbox', undefined)
  const mode = select('mode', 'mode')
  const model = select('model', 'model')
  const level = select('effort', 'thought_level')
  const split = splitComposerOptions([fast, sandbox, model, mode, level])
  assert.equal(split.model, model)
  assert.equal(split.level, level)
  assert.deepEqual(split.menu, [mode, fast, sandbox])
})

test('a missing model or level leaves its place empty', () => {
  const fast: AgentConfigOption = {
    id: 'fast',
    name: 'Fast',
    type: 'boolean',
    currentValue: true
  }
  const split = splitComposerOptions([fast])
  assert.equal(split.model, undefined)
  assert.equal(split.level, undefined)
  assert.deepEqual(split.menu, [fast])
})

test('the value name falls back to the raw value and then to the setting name', () => {
  assert.equal(selectValueName(select('m', 'model', 'b')), 'Beta')
  assert.equal(selectValueName(select('m', 'model', 'zzz')), 'zzz')
  assert.equal(selectValueName(select('m', 'model', '')), 'm')
})
