import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  presetOptions,
  presetTitle,
  templateCaption
} from '@/utils/agent-preset-options'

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
  assert.equal(templateCaption('X', template, 'No level'), 'X · m · high')
  assert.equal(templateCaption(undefined, template, 'No level'), 'x · m · high')
})

test('a null level uses the localized caption in all template pickers', () => {
  const template = { presetId: 'x', modelId: 'm', level: null }
  assert.equal(
    templateCaption('X', template, 'Без уровня'),
    'X · m · Без уровня'
  )
})

test('the agent title falls back to the preset ID', () => {
  assert.equal(presetTitle(PRESETS, 'a'), 'Alpha')
  assert.equal(presetTitle(PRESETS, 'gone'), 'gone')
  assert.equal(presetTitle([], 'a'), 'a')
})
