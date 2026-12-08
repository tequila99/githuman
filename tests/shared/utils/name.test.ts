import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nameKey, normalizeName } from '../../../src/shared/utils/name.ts'

test('the name loses outer spaces and takes the NFC form', () => {
  // "e" and a combining acute accent become one character.
  assert.equal(normalizeName('  Café  '), 'Café')
})

test('names that differ only in case have one key, Cyrillic included', () => {
  assert.equal(nameKey('Review'), nameKey('rEVIEW'))
  assert.equal(nameKey('Проверка'), nameKey(' проверка '))
  assert.notEqual(nameKey('Review 1'), nameKey('Review 2'))
})

test('composed and decomposed forms of one letter have one key', () => {
  assert.equal(nameKey('É'), nameKey('É'.normalize('NFD')))
})
