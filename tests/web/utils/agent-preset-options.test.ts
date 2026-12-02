import { test } from 'node:test'
import assert from 'node:assert/strict'
import { presetOptions, templateCaption } from '@/utils/agent-preset-options'

const PRESETS = [
  { id: 'a', title: 'Alpha', available: true },
  { id: 'b', title: 'Beta', available: false }
]

test('unavailable agents are labelled and disabled', () => {
  assert.deepEqual(presetOptions(PRESETS, 'n/a'), [
    { value: 'a', label: 'Alpha', disable: false },
    { value: 'b', label: 'Beta (n/a)', disable: true }
  ])
})

test('an unavailable agent stays selectable when it is kept', () => {
  assert.equal(presetOptions(PRESETS, 'n/a', 'b')[1]?.disable, false)
})

test('the caption falls back to the preset id', () => {
  const template = { presetId: 'x', modelId: 'm', level: 'high' }
  assert.equal(templateCaption('X', template), 'X · m · high')
  assert.equal(templateCaption(undefined, template), 'x · m · high')
})
