import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  codepoints,
  compareCodeUnits,
  uniqueStrings
} from '../../../src/shared/utils/strings.ts'

test('uniqueStrings trims, drops blanks and keeps the first occurrence', () => {
  assert.deepEqual(uniqueStrings([' a ', 'b', 'a', '', '   ', 'b']), ['a', 'b'])
  assert.deepEqual(uniqueStrings([]), [])
})

test('compareCodeUnits orders by code units, not by locale', () => {
  assert.deepEqual(['b', 'B', 'a', 'á'].sort(compareCodeUnits), [
    'B',
    'a',
    'b',
    'á'
  ])
  assert.equal(compareCodeUnits('x', 'x'), 0)
})

test('codepoints counts Unicode code points, not UTF-16 units', () => {
  assert.equal(codepoints('abc'), 3)
  assert.equal(codepoints('🚀'), 1)
  assert.equal(codepoints('ёлка'), 4)
})
