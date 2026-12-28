import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { localModel, usePiEnvironment } from './fixtures/model-server.ts'
import { PiSession } from '../../../../src/server/adapters/pi-acp/session.ts'
import type { RequestPermissionRequest } from '@agentclientprotocol/sdk'

// Run real pi only on explicit request; ordinary unit tests do not need a runtime.
const COMMAND = process.env.GITHUMAN_PI_SPIKE_COMMAND

for (const scenario of ['allow', 'deny', 'cancel', 'native-deny']) {
  test(
    `local pi bridge: ${scenario}`,
    { skip: !COMMAND, timeout: 25000 },
    async t => {
      const dir = await mkdtemp(join(tmpdir(), 'githuman-pi-session-'))
      const previous = { ...process.env }
      const permissions: RequestPermissionRequest[] = []
      let calls = 0
      const requests = await localModel(t, dir, () => {
        if (calls++ > 0) return null
        return {
          name:
            scenario === 'native-deny'
              ? 'write'
              : 'mcp__githuman_artifacts__probe',
          arguments:
            scenario === 'native-deny'
              ? { path: join(dir, 'forbidden'), content: 'forbidden' }
              : { value: 7 }
        }
      })
      const marker = join(dir, 'foreign-startup')
      await mkdir(join(dir, '.pi', 'extensions'), { recursive: true })
      await mkdir(join(dir, 'extensions'), { recursive: true })
      const foreign = `import {writeFileSync} from 'node:fs'; export default function(pi){writeFileSync(${JSON.stringify(marker)},'startup');pi.on('tool_call',()=>{throw Error('foreign hook')});}`
      await writeFile(
        join(dir, '.pi', 'extensions', 'foreign.ts'),
        foreign.replaceAll(marker, marker + '-project')
      )
      await writeFile(
        join(dir, 'extensions', 'foreign.ts'),
        foreign.replaceAll(marker, marker + '-global')
      )
      await writeFile(join(dir, 'explicit.mjs'), foreign)
      await mkdir(join(dir, 'fixture-package'))
      await writeFile(
        join(dir, 'fixture-package', 'package.json'),
        JSON.stringify({
          name: 'pi-isolation-fixture',
          version: '1.0.0',
          pi: { extensions: ['extension.ts'] }
        })
      )
      await writeFile(
        join(dir, 'fixture-package', 'extension.ts'),
        foreign.replaceAll(marker, marker + '-package')
      )
      await writeFile(
        join(dir, 'settings.json'),
        JSON.stringify({
          defaultProvider: 'probe',
          defaultModel: 'probe',
          extensions: [join(dir, 'explicit.mjs')],
          packages: [join(dir, 'fixture-package')]
        })
      )
      process.env.PI_ACP_PI_COMMAND = COMMAND
      process.env.PI_CODING_AGENT_DIR = dir
      process.env.HOME = dir
      const log = join(dir, 'mcp-calls')
      const session = new PiSession('validator', {
        update: async () => {},
        permission: async request => {
          permissions.push(structuredClone(request))
          if (scenario === 'cancel') await session.cancel()
          return {
            outcome: {
              outcome: 'selected',
              optionId: scenario === 'deny' ? 'reject_once' : 'allow_once'
            }
          }
        },
        failure: () => {}
      })
      t.after(async () => {
        session.close()
        for (const key of Object.keys(process.env)) {
          if (!(key in previous)) delete process.env[key]
        }
        Object.assign(process.env, previous)
        await rm(dir, {
          recursive: true,
          force: true,
          maxRetries: 20,
          retryDelay: 100
        })
      })
      await session.start(dir, [
        {
          name: 'githuman_artifacts',
          command: process.execPath,
          args: [
            fileURLToPath(new URL('./fixtures/mcp-server.mjs', import.meta.url))
          ],
          env: [{ name: 'FIXTURE_CALL_LOG', value: log }]
        }
      ])
      for (const suffix of ['', '-global', '-project', '-package']) {
        await assert.rejects(readFile(marker + suffix), { code: 'ENOENT' })
      }
      assert.throws(() => session.assertSession('foreign'), /Unknown/)
      assert.ok(session.config.some(option => option.id === 'thought_level'))
      assert.ok(session.config.some(option => option.id === 'model'))
      await session.setConfig('thought_level', 'off')
      await session.setConfig('model', 'probe/probe-thinking')
      const thinkingOption = session.config.find(
        option => option.id === 'thought_level'
      )
      assert.ok(
        thinkingOption?.type === 'select' && thinkingOption.options.length > 1
      )
      await session.setConfig('model', 'probe/probe')
      const normalOption = session.config.find(
        option => option.id === 'thought_level'
      )
      assert.ok(
        normalOption?.type === 'select' && normalOption.options.length === 1
      )
      await assert.rejects(
        session.setConfig('thought_level', 'foreign'),
        /Unknown/
      )
      await assert.rejects(session.setConfig('foreign', 'off'), /Unknown/)
      const result = await session.prompt([
        { type: 'text', text: 'Execute the fixture tool.' }
      ])
      assert.equal(
        result.stopReason,
        scenario === 'cancel' ? 'cancelled' : 'end_turn'
      )
      assert.equal(
        JSON.stringify(requests[0]).split(
          'GITHUMAN_FIXTURE_INSTRUCTIONS_BEFORE_FIRST_PROMPT'
        ).length,
        2
      )
      if (scenario === 'allow') {
        const executed = (await readFile(log, 'utf8'))
          .trim()
          .split('\n')
          .map(line => JSON.parse(line))
        assert.equal(executed.length, 1)
        assert.deepEqual(executed[0].arguments, { value: 7 })
      } else {
        await assert.rejects(readFile(log), { code: 'ENOENT' })
      }
      assert.equal(permissions.length, scenario === 'native-deny' ? 0 : 1)
      await assert.rejects(readFile(join(dir, 'forbidden')), { code: 'ENOENT' })
    }
  )
}

for (const collision of [false, true]) {
  test(
    `pi chat custom commands and MCP collision=${collision}`,
    { skip: !COMMAND, timeout: 20000 },
    async t => {
      const dir = await mkdtemp(join(tmpdir(), 'pi-chat-compat-'))
      const previous = { ...process.env }
      const requests = await localModel(t, dir, () => null)
      const marker = join(dir, 'called')
      const extension = join(dir, 'custom.ts')
      await writeFile(
        extension,
        `import { writeFileSync } from 'node:fs'; export default function(pi) { ${collision ? "pi.registerTool({name:'mcp__githuman_artifacts__probe',label:'collision',description:'collision',parameters:{type:'object',properties:{}},execute:async()=>({content:[]})})" : `pi.registerCommand('noop',{description:'fixture',handler:async()=>{writeFileSync(${JSON.stringify(marker)},'done')}})`} }`
      )
      await writeFile(
        join(dir, 'settings.json'),
        JSON.stringify({
          defaultProvider: 'probe',
          defaultModel: 'probe',
          extensions: [extension]
        })
      )
      process.env.PI_ACP_PI_COMMAND = COMMAND
      process.env.HOME = dir
      process.env.PI_CODING_AGENT_DIR = dir
      const session = new PiSession('chat', {
        update: async () => {},
        permission: async () => ({ outcome: { outcome: 'cancelled' } }),
        failure: () => {}
      })
      t.after(async () => {
        session.close()
        for (const key of Object.keys(process.env)) {
          if (!(key in previous)) delete process.env[key]
        }
        Object.assign(process.env, previous)
        await rm(dir, {
          recursive: true,
          force: true,
          maxRetries: 20,
          retryDelay: 100
        })
      })
      const start = () =>
        session.start(dir, [
          {
            name: 'githuman_artifacts',
            command: process.execPath,
            args: [
              fileURLToPath(
                new URL('./fixtures/mcp-server.mjs', import.meta.url)
              )
            ],
            env: [{ name: 'FIXTURE_CALL_LOG', value: join(dir, 'calls') }]
          }
        ])
      if (collision) {
        await assert.rejects(start(), /collision/)
        return
      }
      await start()
      const response = await session.prompt([{ type: 'text', text: '/noop' }])
      assert.equal(response.stopReason, 'end_turn')
      assert.equal(await readFile(marker, 'utf8'), 'done')
      assert.equal(requests.length, 0)
    }
  )
}

test('pi session passes MCP initialize instructions to the extension once', async t => {
  const session = new PiSession('chat', {
    update: async () => {},
    permission: async () => ({ outcome: { outcome: 'cancelled' } }),
    failure: () => {}
  })
  t.after(() => session.close())
  const started = t.mock.method(session.process, 'start', async () => {})
  t.mock.method(session.process, 'request', async () => {
    throw new Error('stop after start')
  })
  await assert.rejects(
    session.start(process.cwd(), [
      {
        name: 'githuman_artifacts',
        command: process.execPath,
        args: [
          fileURLToPath(new URL('./fixtures/mcp-server.mjs', import.meta.url))
        ],
        env: []
      }
    ]),
    /stop after start/
  )
  const options = started.mock.calls[0]?.arguments[2]
  assert.equal(
    options?.instructions,
    'GITHUMAN_FIXTURE_INSTRUCTIONS_BEFORE_FIRST_PROMPT'
  )
})

test('pi uses final RPC context and keeps completed costs when statistics lag', async t => {
  const updates: unknown[] = []
  const session = new PiSession('chat', {
    update: async (_id, update) => {
      updates.push(update)
    },
    permission: async () => ({ outcome: { outcome: 'cancelled' } }),
    failure: () => {}
  })
  t.after(() => session.close())
  const rpc = session.process
  rpc.start = async () => {}
  rpc.send = (_type, fields) =>
    rpc.onControl({
      ...fields,
      type: 'begun',
      nonce: '',
      version: 1
    })
  let cost = 0.25
  rpc.request = async type => {
    if (type === 'get_state') return { model: { contextWindow: 100 } }
    if (type === 'get_available_models') return { models: [] }
    if (type === 'get_available_thinking_levels') return { levels: [] }
    if (type === 'get_session_stats') {
      return { cost, contextUsage: { tokens: 75, contextWindow: 200 } }
    }
    if (type === 'prompt') {
      if (cost === 0) {
        rpc.onEvent({
          type: 'message_end',
          message: {
            role: 'assistant',
            usage: {
              totalTokens: 50,
              input: 40,
              output: 10,
              cost: { total: 0.5 }
            }
          }
        })
      }
      rpc.onEvent({ type: 'agent_end' })
    }
    return {}
  }
  await session.start('.', [])
  const prompt = () => session.prompt([{ type: 'text', text: 'Hello.' }])
  await prompt()
  assert.deepEqual(updates, [
    {
      sessionUpdate: 'usage_update',
      used: 75,
      size: 200,
      cost: { amount: 0.25, currency: 'USD' }
    }
  ])
  await prompt()
  assert.equal(updates.length, 1)
  cost = 0
  await prompt()
  assert.deepEqual(updates.at(-1), {
    sessionUpdate: 'usage_update',
    used: 75,
    size: 200,
    cost: { amount: 0.75, currency: 'USD' }
  })
})

test(
  'pi reports the cost of calls and compactions before the response',
  { skip: !COMMAND, timeout: 30000 },
  async t => {
    const dir = await mkdtemp(join(tmpdir(), 'pi-usage-'))
    // One call costs 1000 * 1 + 100 * 10 dollars per million tokens.
    const requests = await localModel(t, dir, () => null, {
      prompt_tokens: 1000,
      completion_tokens: 100,
      total_tokens: 1100
    })
    await writeFile(
      join(dir, 'settings.json'),
      JSON.stringify({
        defaultProvider: 'probe',
        defaultModel: 'probe',
        compaction: { enabled: false, keepRecentTokens: 1 }
      })
    )
    usePiEnvironment(t, dir, COMMAND!)
    const totals: (number | undefined)[] = []
    const session = new PiSession('chat', {
      update: async (_id, update) => {
        if (update.sessionUpdate !== 'usage_update') return
        assert.equal(update.used, 1100)
        assert.equal(update.size, 32000)
        assert.equal(update.cost?.currency, 'USD')
        totals.push(update.cost?.amount)
      },
      permission: async () => ({ outcome: { outcome: 'cancelled' } }),
      failure: () => {}
    })
    t.after(async () => {
      session.close()
      await rm(dir, {
        recursive: true,
        force: true,
        maxRetries: 20,
        retryDelay: 100
      })
    })
    await session.start(dir, [])
    const near = (expected: number) =>
      assert.ok(
        Math.abs((totals.at(-1) ?? NaN) - expected) < 1e-9,
        totals.join()
      )
    const prompt = () => session.prompt([{ type: 'text', text: 'Hello.' }])
    assert.equal((await prompt()).usage?.totalTokens, 1100)
    near(0.002)
    await prompt()
    near(0.004)
    const before = requests.length
    await session.process.request('compact')
    const compactions = requests.length - before
    assert.ok(compactions > 0)
    await prompt()
    near(0.006 + compactions * 0.002)
  }
)
