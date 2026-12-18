import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isAtLeastRelease,
  parseReleaseVersion
} from '../../../src/server/utils/release-version.ts'

test('parses release triples and flags prereleases', () => {
  assert.deepEqual(parseReleaseVersion('2.2.6'), {
    numbers: [2, 2, 6],
    prerelease: false
  })
  assert.equal(parseReleaseVersion('2.2.6-beta.1')?.prerelease, true)
  assert.equal(parseReleaseVersion('2.2.6+build')?.prerelease, false)
  for (const bad of ['2.2', '01.2.3', 'latest', '', undefined, 3]) {
    assert.equal(parseReleaseVersion(bad), undefined)
  }
})

test('compares a version with a minimum release', () => {
  const minimum = [2, 2, 6] as const
  assert.equal(isAtLeastRelease('2.2.6', minimum), true)
  assert.equal(isAtLeastRelease('2.3.0-beta.1', minimum), true)
  assert.equal(isAtLeastRelease('3.0.0', minimum), true)
  assert.equal(isAtLeastRelease('2.2.5', minimum), false)
  assert.equal(isAtLeastRelease('2.2.6-beta.1', minimum), false)
  assert.equal(isAtLeastRelease(undefined, minimum), false)
})
