import { test } from 'node:test'
import assert from 'node:assert/strict'
import { requestPlacement } from '@/utils/request-placement'

const loaded = { enabled: true, chatsLoaded: true, chats: { c1: {} } }

test('a request without a chat or without agents belongs to the page', () => {
  assert.equal(requestPlacement(loaded, null, 'hold'), 'global')
  assert.equal(
    requestPlacement({ ...loaded, enabled: false }, 'c1', 'hold'),
    'global'
  )
})

test('nothing shows before the list of chats is loaded', () => {
  assert.equal(
    requestPlacement({ ...loaded, chatsLoaded: false }, 'c1', 'global'),
    'hold'
  )
})

test('a shown chat keeps its request; a missing chat follows the absent rule', () => {
  assert.equal(requestPlacement(loaded, 'c1', 'hold'), 'chat')
  assert.equal(requestPlacement(loaded, 'c9', 'global'), 'global')
  assert.equal(requestPlacement(loaded, 'c9', 'hold'), 'hold')
})
