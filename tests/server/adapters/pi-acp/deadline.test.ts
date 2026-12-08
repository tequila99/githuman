import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { RequestError } from '@agentclientprotocol/sdk'
import { PiSession } from '../../../../src/server/adapters/pi-acp/session.ts'

async function readySession(t: TestContext, pendingPrompt = false) {
  const failures: Error[] = []
  const session = new PiSession('chat', {
    update: async () => {},
    permission: async () => ({ outcome: { outcome: 'cancelled' } }),
    failure: error => failures.push(error)
  })
  let rejectPrompt: ((error: Error) => void) | undefined
  const closed = t.mock.method(session.process, 'close', (reason: string) => {
    rejectPrompt?.(new Error(reason))
  })
  t.mock.method(session.process, 'start', async () => {})
  t.mock.method(session.registry, 'connect', async () => {})
  const registryClosed = t.mock.method(
    session.registry,
    'close',
    async () => {}
  )
  t.mock.method(session.process, 'send', (type: string, fields: object) => {
    if (type === 'begin') {
      session.process.onControl({
        ...fields,
        type: 'begun',
        version: 1,
        nonce: 'test'
      })
    }
  })
  t.mock.method(session.process, 'request', async (type: string) => {
    if (type === 'get_state') return { model: { id: 'test', provider: 'test' } }
    if (type === 'get_available_models') return { models: [] }
    if (type === 'get_available_thinking_levels') return { levels: ['off'] }
    if (type === 'prompt' && pendingPrompt) {
      return new Promise<Record<string, unknown>>((_resolve, reject) => {
        rejectPrompt = reject
      })
    }
    return {}
  })
  await session.start(process.cwd(), [])
  t.after(() => session.close())
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const prompt = () => session.prompt([{ type: 'text', text: 'Work' }])
  return { session, failures, closed, registryClosed, prompt }
}

for (const pendingPrompt of [false, true]) {
  test(`pi inactivity closes the session and rejects the turn (pending RPC=${pendingPrompt})`, async t => {
    const { session, failures, closed, registryClosed, prompt } =
      await readySession(t, pendingPrompt)
    const turn = prompt()
    const rejected = assert.rejects(turn, /Pi turn inactivity timeout/)
    await Promise.resolve()
    t.mock.timers.tick(299999)
    assert.equal(failures.length, 0)
    t.mock.timers.tick(1)
    await rejected
    assert.equal(failures.length, 1)
    assert.match(failures[0].message, /start a new chat/)
    assert.equal(closed.mock.callCount(), 1)
    assert.equal(registryClosed.mock.callCount(), 1)
    assert.throws(
      () => session.assertSession(session.id),
      error =>
        error instanceof RequestError &&
        error.code === -32603 &&
        /inactivity/.test(error.message)
    )
    session.process.onFailure()
    session.close()
    t.mock.timers.tick(600000)
    assert.equal(failures.length, 1)
  })
}

for (const type of [
  'message_update',
  'tool_execution_start',
  'tool_execution_update',
  'tool_execution_end'
]) {
  test(`pi ${type} activity keeps a turn alive beyond five minutes`, async t => {
    const { session, failures, prompt } = await readySession(t)
    const turn = prompt()
    await Promise.resolve()
    for (let i = 0; i < 4; i++) {
      t.mock.timers.tick(240000)
      session.process.onEvent({ type })
    }
    assert.equal(failures.length, 0)
    session.process.onEvent({ type: 'agent_end' })
    assert.deepEqual(await turn, { stopReason: 'end_turn' })
    t.mock.timers.tick(600000)
    assert.equal(failures.length, 0)
    session.assertSession(session.id)
    const next = prompt()
    await Promise.resolve()
    session.process.onEvent({ type: 'agent_end' })
    await next
  })
}

test('pi silent long-running tool execution keeps the turn alive', async t => {
  const { session, failures, prompt } = await readySession(t)
  const turn = prompt()
  await Promise.resolve()
  session.process.onEvent({
    type: 'tool_execution_start',
    toolCallId: 'tool-1',
    toolName: 'bash'
  })
  // No events at all while the native tool runs: the deadline must slide.
  for (let i = 0; i < 4; i++) t.mock.timers.tick(300000)
  assert.equal(failures.length, 0)
  session.process.onEvent({ type: 'tool_execution_end', toolCallId: 'tool-1' })
  session.process.onEvent({ type: 'agent_end' })
  assert.deepEqual(await turn, { stopReason: 'end_turn' })
  const next = prompt()
  await Promise.resolve()
  // After the tool finished, silence again leads to the inactivity timeout.
  t.mock.timers.tick(300000)
  await assert.rejects(next, /Pi turn inactivity timeout/)
  assert.equal(failures.length, 1)
})

test('pi cancellation retains the inactivity safeguard if abort never completes the turn', async t => {
  const { session, failures, prompt } = await readySession(t)
  const turn = prompt()
  await Promise.resolve()
  await session.cancel()
  t.mock.timers.tick(300000)
  assert.deepEqual(await turn, { stopReason: 'cancelled' })
  assert.equal(failures.length, 1)
})

test('pi returns per-turn billing usage and resets it before the next prompt', async t => {
  const { session, prompt } = await readySession(t)
  const first = prompt()
  await Promise.resolve()
  session.process.onEvent({
    type: 'message_end',
    message: {
      role: 'assistant',
      responseId: 'one',
      usage: {
        input: 10,
        output: 5,
        cacheRead: 2,
        cacheWrite: 0,
        totalTokens: 17
      }
    }
  })
  session.process.onEvent({ type: 'agent_end' })
  assert.deepEqual(await first, {
    stopReason: 'end_turn',
    usage: {
      inputTokens: 10,
      outputTokens: 5,
      cachedReadTokens: 2,
      cachedWriteTokens: 0,
      totalTokens: 17
    }
  })
  const second = prompt()
  await Promise.resolve()
  session.process.onEvent({ type: 'agent_end' })
  assert.deepEqual(await second, { stopReason: 'end_turn' })
})

test('pi closed and foreign session IDs return ACP errors', async t => {
  const { session } = await readySession(t)
  for (const id of ['foreign', session.id]) {
    if (id === session.id) session.close()
    assert.throws(
      () => session.assertSession(id),
      error =>
        error instanceof RequestError &&
        error.code === -32602 &&
        /Unknown or unavailable/.test(error.message)
    )
  }
})

test('pi process failure keeps its specific reason', async t => {
  const { session, failures } = await readySession(t)
  const reason = 'Pi extension reload requires a new chat.'
  session.process.onFailure(new Error(reason))
  assert.deepEqual(
    failures.map(error => error.message),
    [reason]
  )
  assert.throws(
    () => session.assertSession(session.id),
    error =>
      error instanceof RequestError &&
      error.code === -32603 &&
      error.message === `Internal error: ${reason}`
  )
})

test('current-generation MCP control calls reset the inactivity deadline', async t => {
  const { session, failures, prompt } = await readySession(t)
  t.mock.method(session.registry, 'snapshot', () => ({
    descriptor: {
      name: 'probe',
      originalName: 'probe',
      server: 'fixture',
      description: 'fixture',
      inputSchema: { type: 'object' }
    },
    arguments: {}
  }))
  const turn = prompt()
  await Promise.resolve()
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(240000)
    session.process.onControl({
      type: 'call',
      generation: 1,
      id: String(i),
      name: 'probe',
      arguments: {},
      nonce: 'test',
      version: 1
    })
    await Promise.resolve()
    await Promise.resolve()
  }
  assert.equal(failures.length, 0)
  session.process.onEvent({ type: 'agent_end' })
  await turn
})

test('closing an active pi session clears the inactivity timer', async t => {
  const { session, failures, prompt } = await readySession(t)
  const turn = prompt()
  const rejected = assert.rejects(turn, /Pi session closed/)
  await Promise.resolve()
  session.close()
  await rejected
  t.mock.timers.tick(600000)
  assert.equal(failures.length, 0)
})
