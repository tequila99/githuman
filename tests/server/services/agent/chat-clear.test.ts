import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createSessionRegistry,
  type AgentStreamMessage
} from '../../../../src/server/services/agent/session-registry.ts'
import type { AgentSession } from '../../../../src/server/services/agent/agent-session.ts'
import type { AgentPreset } from '../../../../src/shared/agents/types.ts'
import { ARTIFACT_TASK_INSTRUCTIONS } from '../../../../src/shared/artifact-tools/instructions.ts'

const preset: AgentPreset = {
  id: 'fake',
  title: 'Fake',
  command: process.execPath,
  args: [join(import.meta.dirname, '../../fixtures/fake-acp-agent.ts')],
  env: { FAKE_LEVELS: 'low,high' },
  autoApprovesEdits: false
}

type Registry = ReturnType<typeof createSessionRegistry>

const conflict = (error: { statusCode?: number }) => error.statusCode === 409

async function until(check: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 10_000
  while (!check()) {
    assert.ok(Date.now() < deadline, what)
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

const untilReady = (session: AgentSession) =>
  until(() => session.status === 'ready', 'session did not become ready')

/** Sends a prompt and returns the agent text of that turn. */
async function ask(session: AgentSession, text: string): Promise<string> {
  const after = session.replay(0).envelopes.at(-1)?.id ?? 0
  session.prompt([{ type: 'text', text }], { text })
  await until(() => session.status === 'ready', 'turn did not finish')
  return session
    .replay(after)
    .envelopes.flatMap(({ event }) =>
      event.type === 'message' && event.role === 'agent' ? [event.text] : []
    )
    .join('')
}

function setting(session: AgentSession, id: string): unknown {
  return session.state().config.find(option => option.id === id)?.currentValue
}

function registryWith(
  t: { after: (fn: () => void) => void },
  extra: Partial<Parameters<typeof createSessionRegistry>[0]> = {},
  presets: AgentPreset[] = [preset]
): Registry {
  const registry = createSessionRegistry({
    presets,
    repositoryPath: process.cwd(),
    ...extra
  })
  t.after(() => registry.closeAll())
  return registry
}

test('rename makes the name unique among the other sessions and keeps its own name', async t => {
  const registry = registryWith(t)
  const signals: AgentStreamMessage[] = []
  registry.subscribe(message => signals.push(message))
  const first = registry.create('fake', null, 'Alpha')
  const second = registry.create('fake', null, 'Beta')
  signals.length = 0

  assert.equal(registry.rename(second.id, '  alpha ')?.name, 'alpha (1)')
  assert.equal(second.name, 'alpha (1)')
  assert.ok(signals.some(message => message.type === 'sessions'))
  signals.length = 0
  // The session does not collide with itself, and nothing changes.
  assert.equal(registry.rename(second.id, 'alpha (1)')?.name, 'alpha (1)')
  assert.equal(signals.length, 0)
  assert.equal(registry.rename(first.id, 'Gamma')?.name, 'Gamma')
  assert.equal(registry.rename('missing', 'X'), undefined)
  assert.throws(
    () => registry.rename(first.id, '   '),
    (error: { statusCode?: number }) => error.statusCode === 400
  )
})

test('a service session cannot be renamed or cleared', t => {
  const registry = registryWith(t)
  const validator = registry.create(
    'fake',
    null,
    undefined,
    undefined,
    undefined,
    'validation'
  )
  assert.throws(() => registry.rename(validator.id, 'X'), conflict)
  assert.throws(() => registry.clear(validator.id), conflict)
  assert.equal(registry.clear('missing'), false)
})

test('clear starts a new agent process and keeps the model, the level and auto-approve', async t => {
  const cleared: string[] = []
  const registry = registryWith(t, {
    artifactUrl: () => 'http://127.0.0.1:3847',
    onSessionCleared: id => cleared.push(id)
  })
  const session = registry.create('fake', null, 'Chat')
  await untilReady(session)
  await session.setConfig('model', 'm2')
  await session.setConfig('reasoning_effort', 'high')
  session.setAutoApprove(true)
  const oldPid = await ask(session, 'pid')
  const oldKey = (await ask(session, 'mcp-key')).slice('mcp-key:'.length)
  assert.equal(await ask(session, 'history'), 'history:3')
  assert.ok(registry.authenticateArtifactKey(`Bearer ${oldKey}`))

  assert.equal(registry.clear(session.id), true)
  assert.deepEqual(cleared, [session.id])
  assert.equal(session.status, 'starting')
  // The replay starts with the clear event and has nothing from before it.
  const replay = session.replay(0).envelopes.map(({ event }) => event.type)
  assert.deepEqual(replay, ['clear', 'status'])
  assert.equal(registry.authenticateArtifactKey(`Bearer ${oldKey}`), undefined)

  await untilReady(session)
  assert.equal(setting(session, 'model'), 'm2')
  assert.equal(setting(session, 'reasoning_effort'), 'high')
  assert.equal(session.info().autoApprove, true)
  assert.equal(session.name, 'Chat')
  assert.notEqual(await ask(session, 'pid'), oldPid)
  // The new agent has an empty context.
  assert.equal(await ask(session, 'history'), 'history:2')
  const newKey = (await ask(session, 'mcp-key')).slice('mcp-key:'.length)
  assert.notEqual(newKey, oldKey)
  assert.equal(registry.authenticateArtifactKey(`Bearer ${newKey}`), session.id)
  assert.ok(
    session.replay(0).envelopes.every(({ event }) => event.type !== 'error'),
    'no error after the clear'
  )
})

test('clear repeats session instructions and leaves ordinary and slash prompts intact', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'githuman-clear-instructions-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'requests.jsonl')
  const registry = registryWith(
    t,
    {
      artifactUrl: () => 'http://127.0.0.1:3847/'
    },
    [
      {
        ...preset,
        args: [
          join(
            import.meta.dirname,
            '../../fixtures/fake-acp-session-instructions.mjs'
          )
        ],
        env: {
          FAKE_INIT: JSON.stringify({
            agentCapabilities: { sessionCapabilities: { systemPrompt: {} } }
          }),
          FAKE_REQUESTS_FILE: file
        }
      }
    ]
  )
  const session = registry.create('fake', null)
  await untilReady(session)
  await ask(session, 'Hello')
  assert.equal(registry.clear(session.id), true)
  assert.equal(session.instructionDelivery, undefined)
  await untilReady(session)
  await ask(session, '/help')
  const [first, ordinary, second, slash] = (await readFile(file, 'utf8'))
    .trimEnd()
    .split('\n')
    .map(line => JSON.parse(line))
  assert.equal(first.method, 'session/new')
  assert.equal(first.systemPrompt.mode, 'append')
  assert.ok(
    first.systemPrompt.content[0].text.startsWith(ARTIFACT_TASK_INSTRUCTIONS)
  )
  assert.deepEqual(second, first)
  for (const [request, text] of [
    [ordinary, 'Hello'],
    [slash, '/help']
  ]) {
    assert.deepEqual(request, {
      method: 'session/prompt',
      params: {
        sessionId: 'fake-instructions',
        prompt: [{ type: 'text', text }]
      }
    })
  }
})

test('a new subscriber after a clear gets the state and the new buffer only', async t => {
  const registry = registryWith(t)
  const session = registry.create('fake', null)
  await untilReady(session)
  await ask(session, 'hello')
  registry.clear(session.id)
  await untilReady(session)

  const seen: AgentStreamMessage[] = []
  registry.subscribe(message => seen.push(message), 0)
  assert.equal(seen[0]?.type, 'state')
  assert.equal(seen[0]?.type === 'state' && seen[0].state.status, 'ready')
  const events = seen.flatMap(message =>
    message.type === 'event' ? [message.envelope.event] : []
  )
  assert.equal(events[0]?.type, 'clear')
  assert.ok(events.every(event => event.type !== 'user'))
  assert.deepEqual(events.at(-1), { type: 'status', status: 'ready' })
})

test('a client that missed the clear gets it in the replay after its last id', async t => {
  const registry = registryWith(t)
  const session = registry.create('fake', null)
  await untilReady(session)
  await ask(session, 'hello')
  const last = session.replay(0).envelopes.at(-1)?.id ?? 0
  registry.clear(session.id)
  await untilReady(session)

  const { envelopes, gap } = session.replay(last)
  assert.equal(gap, false)
  assert.equal(envelopes[0]?.event.type, 'clear')
})

test('a template launch stays strict when the chat still uses its model and level', async t => {
  const registry = registryWith(t)
  const session = registry.create(
    'fake',
    null,
    undefined,
    undefined,
    undefined,
    undefined,
    {
      presetId: 'fake',
      modelId: 'm2',
      level: 'high',
      templateId: 'template',
      templateRevision: 1
    }
  )
  await untilReady(session)
  registry.clear(session.id)
  await untilReady(session)
  assert.equal(setting(session, 'model'), 'm2')
  assert.equal(setting(session, 'reasoning_effort'), 'high')
})

test('a model that the new process refuses gives an error, but the chat stays open', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-clear-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const refusing: AgentPreset = {
    ...preset,
    env: {
      FAKE_LEVELS: 'low,high',
      FAKE_STARTS_FILE: join(dir, 'starts'),
      FAKE_REFUSE_MODEL_LATER: '1'
    }
  }
  const registry = registryWith(t, {}, [refusing])
  const session = registry.create('fake', null)
  await untilReady(session)
  await session.setConfig('model', 'm2')
  registry.clear(session.id)
  await untilReady(session)

  assert.equal(setting(session, 'model'), 'm1')
  const errors = session
    .replay(0)
    .envelopes.flatMap(({ event }) =>
      event.type === 'error' ? [event.message] : []
    )
  assert.equal(errors.length, 1)
  assert.match(errors[0] ?? '', /Could not restore/)
  // The refused model has one reason only, not a second "did not restore".
  assert.doesNotMatch(errors[0] ?? '', /did not restore/)
  assert.equal(await ask(session, 'history'), 'history:1')
})

test('a chat without a level gets no error when the new process shows an empty level', async t => {
  // The level setting exists but has no value, so the chat has no level.
  const registry = registryWith(t, {}, [
    { ...preset, env: { FAKE_LEVELS: '' } }
  ])
  const session = registry.create('fake', null)
  await untilReady(session)
  assert.equal(session.modelLaunch()?.level, null)
  registry.clear(session.id)
  await untilReady(session)
  assert.ok(
    session.replay(0).envelopes.every(({ event }) => event.type !== 'error'),
    'no error after the clear'
  )
})

test('clear is refused while the agent answers or the chat is locked', async t => {
  const registry = registryWith(t)
  const session = registry.create('fake', null)
  // A starting session is not ready yet.
  assert.throws(() => registry.clear(session.id), conflict)
  await untilReady(session)

  session.prompt([{ type: 'text', text: 'slow' }], { text: 'slow' })
  assert.throws(() => registry.clear(session.id), conflict)
  await session.cancel()
  await untilReady(session)

  session.setReserved(true)
  assert.throws(() => registry.clear(session.id), conflict)
  session.setReserved(false)

  const other = registry.create('fake', null)
  session.setBlockedBy(other.id)
  assert.throws(() => registry.clear(session.id), conflict)
  session.setBlockedBy(undefined)

  session.setInitialContext('githuman://handoff/x', 'snapshot', () => true)
  assert.throws(() => registry.clear(session.id), /handoff/)
})

test('closing the chat during a clear stops the new start', async t => {
  const registry = registryWith(t)
  const session = registry.create('fake', null)
  await untilReady(session)
  registry.clear(session.id)
  registry.close(session.id)
  assert.equal(session.status, 'closed')
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.equal(session.status, 'closed')
  assert.equal(session.info().error, null)
})

test('a silently ignored model after clear is reported without closing the chat', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'chat-clear-ignore-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const ignoring: AgentPreset = {
    ...preset,
    env: {
      FAKE_LEVELS: 'low,high',
      FAKE_STARTS_FILE: join(dir, 'starts'),
      FAKE_IGNORE_MODEL_LATER: '1'
    }
  }
  const registry = registryWith(t, {}, [ignoring])
  const session = registry.create('fake', null)
  await untilReady(session)
  await session.setConfig('model', 'm2')
  registry.clear(session.id)
  await untilReady(session)
  assert.equal(setting(session, 'model'), 'm1')
  assert.ok(
    session
      .replay(0)
      .envelopes.some(
        ({ event }) =>
          event.type === 'error' &&
          /did not restore "model"/.test(event.message)
      )
  )
  assert.equal(await ask(session, 'history'), 'history:1')
})
