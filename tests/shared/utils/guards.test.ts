import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isOneOf,
  isRecord,
  isFiniteNumber
} from '../../../src/shared/utils/guards.ts'

test('plain objects are records, including empty ones and class instances', () => {
  assert.equal(isRecord({}), true)
  assert.equal(isRecord({ a: 1 }), true)
  assert.equal(isRecord(Object.create(null)), true)
  assert.equal(isRecord(new Map()), true)
})

test('null, arrays and primitives are not records', () => {
  for (const value of [null, undefined, [], [1], 'text', 42, true, () => {}]) {
    assert.equal(isRecord(value), false, String(value))
  }
})

test('finite numbers exclude non-numbers, NaN and infinities', () => {
  for (const value of [0, -0, 1.5, -42, Number.MAX_VALUE, Number.MIN_VALUE]) {
    assert.equal(isFiniteNumber(value), true)
  }
  for (const value of [
    NaN,
    Infinity,
    -Infinity,
    '42',
    '',
    null,
    undefined,
    true,
    {},
    []
  ]) {
    assert.equal(isFiniteNumber(value), false)
  }
})

test('isOneOf accepts only the listed literals', () => {
  const values = ['a', 'b'] as const
  assert.equal(isOneOf('a', values), true)
  assert.equal(isOneOf('b', values), true)
  assert.equal(isOneOf('c', values), false)
  assert.equal(isOneOf(undefined, values), false)
  assert.equal(isOneOf(['a'], values), false)
})
