import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeTemplateName,
  templateNameKey
} from '../../../src/shared/agent-templates/name.ts'

test('the name loses outer spaces and takes the NFC form', () => {
  // "e" and a combining acute accent become one character.
  assert.equal(normalizeTemplateName('  Café  '), 'Café')
})

test('names that differ only in case have one key, Cyrillic included', () => {
  assert.equal(templateNameKey('Review'), templateNameKey('rEVIEW'))
  assert.equal(templateNameKey('Проверка'), templateNameKey(' проверка '))
  assert.notEqual(templateNameKey('Review 1'), templateNameKey('Review 2'))
})

test('composed and decomposed forms of one letter have one key', () => {
  assert.equal(templateNameKey('É'), templateNameKey('É'))
})
