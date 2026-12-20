import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { AgentSession } from '../../../../src/server/services/agent/agent-session.ts'
import {
  buildSessionInstructions,
  prepareSessionInstructions,
  selectInstructionChannel
} from '../../../../src/server/services/agent/session-instructions.ts'
import { createSessionRegistry } from '../../../../src/server/services/agent/session-registry.ts'
import { ARTIFACT_MCP_SERVER_NAME } from '../../../../src/shared/artifacts/mcp-constants.ts'
import { ARTIFACT_TASK_INSTRUCTIONS } from '../../../../src/shared/artifact-tools/instructions.ts'

const acp = { agentCapabilities: { sessionCapabilities: { systemPrompt: {} } } }
const claude = (version: string) => ({
  agentInfo: { name: '@agentclientprotocol/claude-agent-acp', version }
})
const context = { eligible: true, hasArtifactMcp: true, mcpVisible: false }
const text = buildSessionInstructions(context)

test('selects append by ACP capability, then accepts compatible stable Claude releases', () => {
  assert.equal(selectInstructionChannel(acp), 'acp')
  assert.equal(selectInstructionChannel({ ...claude('0.84.0'), ...acp }), 'acp')
  assert.equal(selectInstructionChannel(claude('0.84.0')), 'claude-meta')
  assert.equal(selectInstructionChannel(claude('0.84.9+build')), 'claude-meta')
  for (const version of [
    '0.83.0',
    '0.85.0',
    '0.84.0-beta.1',
    '0.84',
    'latest'
  ]) {
    assert.equal(selectInstructionChannel(claude(version)), 'none')
  }
  for (const malformed of [undefined, null, false, 'append', []]) {
    assert.equal(selectInstructionChannel(malformed), 'none')
    assert.equal(
      selectInstructionChannel({
        agentCapabilities: { sessionCapabilities: { systemPrompt: malformed } }
      }),
      'none'
    )
  }
})

test('builds only applicable sources and encodes append for the selected channel', () => {
  assert.ok(text?.startsWith(ARTIFACT_TASK_INSTRUCTIONS))
  assert.equal(
    buildSessionInstructions({ ...context, eligible: false }),
    undefined
  )
  assert.equal(
    buildSessionInstructions({ ...context, hasArtifactMcp: false }),
    undefined
  )
  assert.equal(
    buildSessionInstructions({ ...context, mcpVisible: true }),
    undefined
  )
  assert.deepEqual(prepareSessionInstructions(acp, context), {
    delivery: { channel: 'acp', reason: 'sent' },
    fields: {
      systemPrompt: { mode: 'append', content: [{ type: 'text', text }] }
    }
  })
  assert.deepEqual(prepareSessionInstructions(claude('0.84.0'), context), {
    delivery: { channel: 'claude-meta', reason: 'sent' },
    fields: { _meta: { systemPrompt: { append: text } } }
  })
})

const cases = [
  {
    title: 'ACP capability',
    init: acp,
    reason: 'sent',
    systemPrompt: { mode: 'append', content: [{ type: 'text', text }] }
  },
  {
    title: 'unknown adapter with capability',
    init: { ...acp, agentInfo: { name: 'Custom', version: '1' } },
    reason: 'sent',
    systemPrompt: { mode: 'append', content: [{ type: 'text', text }] }
  },
  { title: 'MCP-aware Claude', init: claude('0.84.0'), reason: 'mcp-visible' },
  {
    title: 'MCP-aware OpenCode',
    init: { agentInfo: { name: 'OpenCode', version: '2.4.4' } },
    reason: 'mcp-visible'
  },
  { title: 'no capability', init: {}, reason: 'no-channel' },
  {
    title: 'unrelated MCP',
    init: acp,
    mcpName: 'unrelated',
    reason: 'no-artifact-mcp'
  },
  {
    title: 'validation',
    init: acp,
    kind: 'validation',
    reason: 'not-eligible'
  },
  { title: 'wiki', init: acp, kind: 'wiki', reason: 'not-eligible' },
  {
    title: 'permission policy',
    init: acp,
    permissionPolicy: () => ({ allow: false, reason: 'test' }),
    reason: 'not-eligible'
  }
] as const

for (const scenario of cases) {
  test(`session/new sends applicable instructions on the wire: ${scenario.title}`, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'githuman-session-instructions-'))
    const file = join(dir, 'requests.jsonl')
    const session = new AgentSession({
      name: 'Fake',
      cwd: dir,
      preset: {
        id: 'fake',
        title: 'Fake',
        command: process.execPath,
        args: [
          join(
            import.meta.dirname,
            '../../fixtures/fake-acp-session-instructions.mjs'
          )
        ],
        env: {
          FAKE_INIT: JSON.stringify(scenario.init),
          FAKE_REQUESTS_FILE: file
        },
        autoApprovesEdits: false
      },
      mcpServers: [
        {
          name:
            'mcpName' in scenario ? scenario.mcpName : ARTIFACT_MCP_SERVER_NAME,
          command: process.execPath,
          args: [],
          env: []
        }
      ],
      ...('kind' in scenario ? { kind: scenario.kind } : {}),
      ...('permissionPolicy' in scenario
        ? { permissionPolicy: scenario.permissionPolicy }
        : {}),
      onMissingInstructionChannel
    })
    const missing: string[][] = []
    function onMissingInstructionChannel(id: string, presetId: string) {
      missing.push([id, presetId])
    }
    t.after(async () => {
      session.close()
      await rm(dir, { recursive: true, force: true })
    })
    await session.start()
    assert.equal(session.status, 'ready', session.info().error ?? '')
    assert.equal(session.instructionDelivery?.reason, scenario.reason)
    assert.deepEqual(
      missing,
      scenario.reason === 'no-channel' ? [[session.id, 'fake']] : []
    )
    assert.ok(
      session.replay(0).envelopes.every(({ event }) => event.type !== 'error')
    )
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {
      method: 'session/new',
      ...('systemPrompt' in scenario
        ? { systemPrompt: scenario.systemPrompt }
        : {})
    })
  })
}

test('opening a capability probe sends no session instructions', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'githuman-instructions-probe-'))
  const file = join(dir, 'requests.jsonl')
  const registry = createSessionRegistry({
    repositoryPath: dir,
    artifactUrl: () => 'http://127.0.0.1:3847/',
    presets: [
      {
        id: 'fake',
        title: 'Fake',
        command: process.execPath,
        args: [
          join(
            import.meta.dirname,
            '../../fixtures/fake-acp-session-instructions.mjs'
          )
        ],
        env: { FAKE_INIT: JSON.stringify(acp), FAKE_REQUESTS_FILE: file },
        autoApprovesEdits: false
      }
    ]
  })
  t.after(async () => {
    registry.closeAll()
    await rm(dir, { recursive: true, force: true })
  })
  const probe = await registry.openProbe('fake')
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {
    method: 'session/new'
  })
  probe.close()
})
