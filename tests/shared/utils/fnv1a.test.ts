import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fnv1a } from '../../../src/shared/utils/fnv1a.ts'

test('FNV-1a preserves stable unsigned UTF-16 fingerprints', () => {
  assert.equal(fnv1a(''), 2166136261)
  assert.equal(fnv1a('hello'), 1335831723)
  assert.equal(fnv1a('a'), 3826002220)
  assert.equal(fnv1a('🙂'), fnv1a('\ud83d\ude42'))
  assert.notEqual(fnv1a('ab'), fnv1a('ba'))
})
