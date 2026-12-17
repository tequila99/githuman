import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agentChatStatus } from '@/utils/agent-chat-status'

test('a system request makes a ready or busy chat wait for the user', () => {
  assert.equal(agentChatStatus({ permissions: [], status: 'ready' }), 'idle')
  assert.equal(
    agentChatStatus({ permissions: [], status: 'ready' }, true),
    'attention'
  )
  assert.equal(
    agentChatStatus({ permissions: [], status: 'busy' }, true),
    'attention'
  )
})
