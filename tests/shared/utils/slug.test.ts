import assert from 'node:assert/strict'
import { test } from 'node:test'
import { slugify, uniqueSlug } from '../../../src/shared/utils/slug.ts'

test('slugify transliterates Cyrillic, strips accents and limits the length', () => {
  assert.equal(slugify('Моя Вики: Щука и ёж'), 'moya-viki-schuka-i-ezh')
  assert.equal(slugify('Café Déjà vu'), 'cafe-deja-vu')
  assert.equal(slugify('🚀🎉'), '')
  assert.equal(slugify('--A  b--'), 'a-b')
  assert.equal(slugify('abcdefgh', 4), 'abcd')
})

test('uniqueSlug uses the fallback and numbered suffixes within the limit', () => {
  assert.equal(uniqueSlug('🚀', new Set()), 'item')
  assert.equal(uniqueSlug('🚀', new Set(), { fallback: 'wiki' }), 'wiki')
  assert.equal(uniqueSlug('Test', new Set(['test', 'test-2'])), 'test-3')
  const first = uniqueSlug('a'.repeat(80), new Set(), { max: 5 })
  assert.equal(first, 'aaaaa')
  assert.equal(
    uniqueSlug('a'.repeat(80), new Set([first]), { max: 5 }),
    'aaa-2'
  )
})
