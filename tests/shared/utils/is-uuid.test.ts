import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isUuid,
  UUID_PATTERN_SOURCE
} from '../../../src/shared/utils/is-uuid.ts'

// Reuse one valid value to isolate each malformed field.
const UUID = '01234567-89ab-4cde-8fab-0123456789ab'

test('UUID checks accept supported versions and variants in either case', () => {
  for (const version of '12345678') {
    for (const variant of '89ab') {
      const id = `01234567-89ab-${version}cde-${variant}fab-0123456789ab`
      assert.ok(isUuid(id), id)
      assert.ok(isUuid(id.toUpperCase()), id)
    }
  }
})

test('UUID runtime and schema checks reject malformed fields and extra characters', () => {
  const pattern = new RegExp(UUID_PATTERN_SOURCE)
  for (const value of [
    '-'.repeat(36),
    'f'.repeat(36),
    UUID.replace('-89ab-', '89ab--'),
    UUID.replace('-4cde-', '-0cde-'),
    UUID.replace('-4cde-', '-9cde-'),
    UUID.replace('-8fab-', '-7fab-'),
    UUID.replace('-8fab-', '-cfab-'),
    UUID.replace('01234567', 'g1234567'),
    '00000000-0000-0000-0000-000000000000',
    UUID.slice(1),
    ` ${UUID}`,
    `${UUID}x`,
    ...['\n', '\r', '\r\n', '\u2028', '\u2029', '\0'].map(end => UUID + end)
  ]) {
    assert.equal(isUuid(value), false, JSON.stringify(value))
    assert.equal(pattern.test(value), false, JSON.stringify(value))
  }
})

test('UUID checks reject values that are not strings', () => {
  for (const value of [null, undefined, 42, {}, [UUID]]) {
    assert.equal(isUuid(value), false)
  }
})
