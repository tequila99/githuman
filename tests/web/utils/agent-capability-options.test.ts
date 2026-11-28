import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  levelOptions,
  modelOptions,
  pickLevel
} from '@/utils/agent-capability-options'
import type { AgentModelCapability } from '@/api/types'

const MODELS: AgentModelCapability[] = [
  {
    value: 'a',
    name: 'Model A',
    levels: [
      { value: 'low', name: 'low' },
      { value: 'high', name: 'high' }
    ]
  },
  { value: 'b', name: 'b', levels: [{ value: 'medium', name: 'medium' }] },
  { value: 'c', name: 'Model C', levels: null },
  { value: 'd', name: 'Model D', levels: [] }
]
const notListed = (value: string) => `${value} (gone)`

test('model labels show the name and the value, a gone saved model stays on top', () => {
  assert.deepEqual(
    modelOptions(MODELS, 'x', notListed).map(o => [o.value, o.label]),
    [
      ['x', 'x (gone)'],
      ['a', 'Model A (a)'],
      ['b', 'b'],
      ['c', 'Model C (c)'],
      ['d', 'Model D (d)']
    ]
  )
  assert.equal(modelOptions(MODELS, 'a', notListed).length, 4)
  assert.deepEqual(modelOptions([], undefined, notListed), [])
})

test('the levels of a model come from that model', () => {
  const result = levelOptions(MODELS, 'a', undefined, notListed)
  assert.equal(result.state, 'known')
  assert.deepEqual(
    result.options.map(o => o.value),
    ['low', 'high']
  )
  assert.equal(levelOptions(MODELS, 'b', undefined, notListed).state, 'known')
})

test('a saved level that the model no longer lists stays visible', () => {
  const result = levelOptions(MODELS, 'a', 'xhigh', notListed)
  assert.deepEqual(
    result.options.map(o => [o.value, o.notListed]),
    [
      ['xhigh', true],
      ['low', false],
      ['high', false]
    ]
  )
})

test('a model with no levels is a state of its own and offers nothing', () => {
  const result = levelOptions(MODELS, 'd', 'low', notListed)
  assert.equal(result.state, 'none')
  assert.deepEqual(result.options, [])
})

test('unknown levels offer every level that any model showed', () => {
  const result = levelOptions(MODELS, 'c', undefined, notListed)
  assert.equal(result.state, 'unknown')
  assert.deepEqual(
    result.options.map(o => o.value),
    ['low', 'high', 'medium']
  )
})

test('with no level known at all the defaults are offered', () => {
  const result = levelOptions([], null, undefined, notListed)
  assert.equal(result.state, 'unknown')
  assert.deepEqual(
    result.options.map(o => o.value),
    ['low', 'medium', 'high']
  )
})

test('the picked level is the wanted one, then medium, then the first', () => {
  const options = levelOptions(MODELS, 'a', undefined, notListed).options
  assert.equal(pickLevel(options, 'high'), 'high')
  assert.equal(pickLevel(options, 'xhigh'), 'low')
  const withMedium = levelOptions(MODELS, 'c', undefined, notListed).options
  assert.equal(pickLevel(withMedium, 'xhigh'), 'medium')
  assert.equal(pickLevel([], 'low'), '')
})
