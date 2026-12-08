import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codepoints, uniqueStrings } from '../../../src/shared/utils/strings.ts'

test('uniqueStrings trims, drops blanks and keeps the first occurrence', () => {
  assert.deepEqual(uniqueStrings([' a ', 'b', 'a', '', '   ', 'b']), ['a', 'b'])
  assert.deepEqual(uniqueStrings([]), [])
})

test('codepoints counts Unicode code points, not UTF-16 units', () => {
  assert.equal(codepoints('abc'), 3)
  assert.equal(codepoints('🚀'), 1)
  assert.equal(codepoints('ёлка'), 4)
})
