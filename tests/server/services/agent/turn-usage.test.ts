import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createSessionRegistry } from '../../../../src/server/services/agent/session-registry.ts'
import type { AgentChatEvent } from '../../../../src/shared/agents/types.ts'

test('a wiki session exposes final ACP billing counters before stop closes it', async t => {
  const registry = createSessionRegistry({
    repositoryPath: process.cwd(),
    presets: [
      {
        id: 'fake',
        title: 'Fake',
        command: process.execPath,
        args: [join(import.meta.dirname, '../../fixtures/fake-acp-agent.ts')],
        autoApprovesEdits: false
      }
    ]
  })
  t.after(() => registry.closeAll())
  const events: AgentChatEvent[] = []
  registry.subscribe(message => {
    if (message.type === 'event') events.push(message.envelope.event)
  })
  const session = registry.create(
    'fake',
    null,
    'Wiki',
    undefined,
    undefined,
    'wiki'
  )
  const deadline = Date.now() + 10000
  while (session.status === 'starting') {
    assert.ok(Date.now() < deadline)
    await delay(10)
  }
  assert.equal(session.status, 'ready')
  session.onEvent(({ event }) => {
    if (event.type === 'stop') registry.close(session.id)
  })
  session.prompt([{ type: 'text', text: 'billing-usage' }], {
    text: 'billing-usage'
  })
  while (!events.some(event => event.type === 'stop')) {
    assert.ok(Date.now() < deadline)
    await delay(10)
  }
  assert.deepEqual(
    events.find(event => event.type === 'stop'),
    {
      type: 'stop',
      stopReason: 'end_turn',
      usage: {
        totalTokens: 60,
        inputTokens: 20,
        outputTokens: 10,
        cachedReadTokens: 30,
        thoughtTokens: 4
      }
    }
  )
})
