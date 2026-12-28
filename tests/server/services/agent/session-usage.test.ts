import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createSessionRegistry } from '../../../../src/server/services/agent/session-registry.ts'
import type { AgentSession } from '../../../../src/server/services/agent/agent-session.ts'
import type { AgentPreset } from '../../../../src/shared/agents/types.ts'

const preset: AgentPreset = {
  id: 'fake',
  title: 'Fake',
  command: process.execPath,
  args: [join(import.meta.dirname, '../../fixtures/fake-acp-agent.ts')],
  autoApprovesEdits: false
}

async function untilReady(session: AgentSession): Promise<void> {
  const deadline = Date.now() + 10_000
  while (session.status !== 'ready') {
    assert.ok(Date.now() < deadline, 'session did not become ready')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

async function ask(session: AgentSession, text: string): Promise<void> {
  session.prompt([{ type: 'text', text }], { text })
  await untilReady(session)
}

function setup(t: TestContext) {
  const calls: string[] = []
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd(),
    limits: {
      sessionOpened: (opened, id) => calls.push(`open ${opened.id} ${id}`),
      sessionClosed: (presetId, id) => calls.push(`close ${presetId} ${id}`),
      turnEnded: presetId => calls.push(`turn ${presetId}`)
    }
  })
  t.after(() => registry.closeAll())
  return { registry, calls }
}

test('the state keeps the context load and the usage of the last turn until a clear', async t => {
  const { registry } = setup(t)
  const session = registry.create('fake', null)
  await untilReady(session)
  assert.equal(session.state().usage, null)
  assert.equal(session.state().turnUsage, null)

  await ask(session, 'cost:0.1')
  await ask(session, 'cost:0.3')
  const { usage, turnUsage } = session.state()
  assert.equal(usage?.size, 200_000)
  assert.equal(usage?.cost, 0.3)
  assert.equal(turnUsage?.cost?.amount, 0.2)

  // The context stays known, but a turn without a report must not show old numbers.
  await ask(session, 'hello')
  assert.equal(session.state().usage?.cost, 0.3)
  assert.equal(session.state().turnUsage, null)

  registry.clear(session.id)
  assert.equal(session.state().usage, null)
  await untilReady(session)
})

test('the limits follow sessions of every kind, but not a model probe', async t => {
  const { registry, calls } = setup(t)
  const probe = await registry.openProbe('fake')
  probe.close()
  assert.deepEqual(calls, [])

  const chat = registry.create('fake', null)
  const wiki = registry.create(
    'fake',
    null,
    undefined,
    undefined,
    undefined,
    'wiki'
  )
  await untilReady(chat)
  // A failed turn counts: the limit can be the reason.
  await ask(chat, 'cost:0.1:fail')
  registry.close(wiki.id)
  registry.close(chat.id)
  assert.deepEqual(calls, [
    `open fake ${chat.id}`,
    `open fake ${wiki.id}`,
    'turn fake',
    'turn fake',
    `close fake ${wiki.id}`,
    'turn fake',
    `close fake ${chat.id}`
  ])
})
