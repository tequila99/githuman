import { test } from 'node:test'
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
  env: { FAKE_COMMANDS: '1' },
  autoApprovesEdits: false
}

async function until(check: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 10_000
  while (!check()) {
    assert.ok(Date.now() < deadline, what)
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

function start(t: { after: (fn: () => void) => void }): AgentSession {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  return registry.create('fake', null, 'Chat')
}

const names = (session: AgentSession) =>
  (session.state().commands ?? []).map(command => command.name)

const commandEvents = (session: AgentSession, after = 0) =>
  session
    .replay(after)
    .envelopes.filter(({ event }) => event.type === 'commands')

async function ask(session: AgentSession, text: string): Promise<void> {
  session.prompt([{ type: 'text', text }], { text })
  await until(() => session.status === 'ready', 'turn did not finish')
}

test('the announced commands reach the state and a late subscriber', async t => {
  const session = start(t)
  await until(() => names(session).length > 0, 'no commands')
  assert.deepEqual(session.state().commands, [
    { name: 'usage', description: 'Show usage' },
    { name: 'review', description: 'Review changes', hint: 'path' }
  ])
  assert.equal(commandEvents(session).length, 1)
})

test('a new list replaces the old one; the same list sends no event', async t => {
  const session = start(t)
  await until(() => names(session).length > 0, 'no commands')
  await until(() => session.status === 'ready', 'not ready')
  await ask(session, 'commands-repeat')
  assert.equal(commandEvents(session).length, 1)
  await ask(session, 'commands-update')
  assert.deepEqual(names(session), ['compact'])
  assert.equal(commandEvents(session).length, 2)
})

test('clear empties the list until the new agent announces it', async t => {
  const registry = createSessionRegistry({
    presets: [preset],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  const session = registry.create('fake', null, 'Chat')
  await until(() => names(session).length > 0, 'no commands')
  await until(() => session.status === 'ready', 'not ready')
  assert.equal(registry.clear(session.id), true)
  assert.deepEqual(session.state().commands, [])
  await until(() => names(session).length > 0, 'no commands after clear')
  assert.deepEqual(names(session), ['usage', 'review'])
})
