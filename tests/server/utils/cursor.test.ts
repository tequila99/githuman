import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeCursor, encodeCursor } from '../../../src/server/utils/cursor.ts'

test('encodeCursor round-trips a JSON object as base64url', () => {
  const token = encodeCursor({ offset: 20, epoch: 3, digest: 'abc' })
  assert.deepEqual(decodeCursor(token), {
    offset: 20,
    epoch: 3,
    digest: 'abc'
  })
})

test('decodeCursor rejects non-object and malformed tokens', () => {
  for (const value of [
    encodeCursor([1, 2]),
    encodeCursor(null),
    encodeCursor('text'),
    'not-base64',
    Buffer.from('{').toString('base64url')
  ]) {
    assert.equal(decodeCursor(value), null, value)
  }
})
