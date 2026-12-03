import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createSessionRegistry } from '../../../../src/server/services/agent/session-registry.ts'
import type { AgentLaunch } from '../../../../src/shared/agent-templates/types.ts'

const AGENT = join(import.meta.dirname, '../../fixtures/fake-acp-agent.ts')

function launch(modelId: string, level: string | null): AgentLaunch {
  return {
    templateId: 'template-1',
    templateRevision: 1,
    presetId: 'fake',
    modelId,
    level
  }
}

/** Starts a session with the fake agent and waits until it is ready or closed. */
async function start(
  t: TestContext,
  env: Record<string, string>,
  value: AgentLaunch
) {
  const registry = createSessionRegistry({
    presets: [
      {
        id: 'fake',
        title: 'Fake',
        command: process.execPath,
        args: [AGENT],
        autoApprovesEdits: false,
        env
      }
    ],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  const session = registry.create(
    'fake',
    null,
    undefined,
    undefined,
    undefined,
    undefined,
    value
  )
  const deadline = Date.now() + 10_000
  while (session.status === 'starting') {
    assert.ok(Date.now() < deadline, 'session did not leave "starting"')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  return session
}

const setting = (
  session: Awaited<ReturnType<typeof start>>,
  category: string
) => session.state().config.find(item => item.category === category)

test('the model and the level are applied and confirmed before ready', async t => {
  const session = await start(
    t,
    { FAKE_LEVELS: 'low,medium,high' },
    launch('m2', 'medium')
  )
  assert.equal(session.status, 'ready')
  assert.equal(setting(session, 'model')?.currentValue, 'm2')
  assert.equal(setting(session, 'thought_level')?.currentValue, 'medium')

  // The settings reach the stream before the status "ready", so no prompt can precede them.
  const events = session.replay(0).envelopes.map(item => item.event)
  const ready = events.findIndex(
    event => event.type === 'status' && event.status === 'ready'
  )
  const applied = events.findIndex(
    event =>
      event.type === 'config' &&
      event.options.some(
        option =>
          option.category === 'thought_level' &&
          option.currentValue === 'medium'
      )
  )
  assert.ok(applied >= 0 && applied < ready)
})

test('the levels are read again after the model changed', async t => {
  const env = { FAKE_LEVELS: 'low,high', FAKE_LEVELS_M2: 'medium' }
  const session = await start(t, env, launch('m2', 'medium'))
  assert.equal(session.status, 'ready')
  assert.equal(setting(session, 'thought_level')?.currentValue, 'medium')
})

test('a level that the chosen model does not offer closes the session', async t => {
  const env = { FAKE_LEVELS: 'low,high', FAKE_LEVELS_M2: 'medium' }
  const session = await start(t, env, launch('m2', 'high'))
  assert.equal(session.status, 'closed')
  assert.match(session.info().error ?? '', /level_missing/)
  assert.match(
    session.info().error ?? '',
    /"m2" does not offer the level "high"/
  )
})

test('a model that the agent does not list closes the session', async t => {
  const session = await start(
    t,
    { FAKE_LEVELS: 'high' },
    launch('gone', 'high')
  )
  assert.equal(session.status, 'closed')
  assert.match(session.info().error ?? '', /model_missing/)
  // The model stays what the agent chose: nothing was replaced.
  assert.equal(setting(session, 'model')?.currentValue, 'm1')
})

test('an agent without a reasoning level setting closes the session', async t => {
  const session = await start(t, {}, launch('m2', 'high'))
  assert.equal(session.status, 'closed')
  assert.match(session.info().error ?? '', /capability_missing/)
})

test('an agent that refuses the level closes the session', async t => {
  const session = await start(
    t,
    { FAKE_LEVELS: 'low,high', FAKE_REFUSE_LEVEL: '1' },
    launch('m1', 'high')
  )
  assert.equal(session.status, 'closed')
  assert.match(session.info().error ?? '', /check_failed/)
  assert.match(session.info().error ?? '', /level refused/)
})

test('an agent that reports another model than asked closes the session', async t => {
  const session = await start(
    t,
    { FAKE_LEVELS: 'high', FAKE_IGNORE_MODEL: '1' },
    launch('m2', 'high')
  )
  assert.equal(session.status, 'closed')
  assert.match(session.info().error ?? '', /mismatch/)
})

test('a session without a launch keeps the settings of the agent', async t => {
  const registry = createSessionRegistry({
    presets: [
      {
        id: 'fake',
        title: 'Fake',
        command: process.execPath,
        args: [AGENT],
        autoApprovesEdits: false,
        env: { FAKE_LEVELS: 'low,high' }
      }
    ],
    repositoryPath: process.cwd()
  })
  t.after(() => registry.closeAll())
  const session = registry.create('fake', null)
  while (session.status === 'starting') {
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.equal(session.status, 'ready')
  assert.equal(setting(session, 'model')?.currentValue, 'm1')
})

const noLevelEnvironments: Record<string, string>[] = [
  {},
  { FAKE_LEVELS: '' },
  { FAKE_LEVELS: 'low,high', FAKE_LEVELS_M2: '' },
  { FAKE_LEVELS: 'low,high', FAKE_NO_LEVEL_M2: '1' }
]
for (const env of noLevelEnvironments) {
  test(`null level launches without a set-level request: ${JSON.stringify(env)}`, async t => {
    const session = await start(
      t,
      { ...env, FAKE_FORBID_SET_LEVEL: '1' },
      launch('m2', null)
    )
    assert.equal(session.status, 'ready', session.info().error ?? '')
    assert.equal(setting(session, 'model')?.currentValue, 'm2')
  })
}

test('null level refuses a model that now lists levels before any prompt', async t => {
  const session = await start(t, { FAKE_LEVELS_M2: 'high' }, launch('m2', null))
  assert.equal(session.status, 'closed')
  assert.match(session.info().error ?? '', /level_required/)
  assert.equal(
    session.replay(0).envelopes.some(item => item.event.type === 'user'),
    false
  )
})

test('null level still requires the agent to confirm the model', async t => {
  const session = await start(t, { FAKE_IGNORE_MODEL: '1' }, launch('m2', null))
  assert.equal(session.status, 'closed')
  assert.match(session.info().error ?? '', /mismatch/)
})
