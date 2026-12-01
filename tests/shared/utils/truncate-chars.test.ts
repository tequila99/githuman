import assert from 'node:assert/strict'
import { test } from 'node:test'
import { truncateChars } from '../../../src/shared/utils/truncate-chars.ts'

test('a short text stays unchanged', () => {
  assert.equal(truncateChars('abc', 5), 'abc')
  assert.equal(truncateChars('abc', 3), 'abc')
})

test('a long text is cut at the limit', () => {
  assert.equal(truncateChars('abcdef', 3), 'abc')
  assert.equal(truncateChars('abc', 0), '')
})

test('a surrogate pair counts as one character', () => {
  assert.equal(truncateChars('a😀b😀c', 3), 'a😀b')
})
