import type {
  AgentChatEnvelope,
  AgentSessionInfo
} from '../../../../src/shared/agents/types.ts'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, delimiter } from 'node:path'
import { pathToFileURL } from 'node:url'

// A fresh process freezes its trusted descriptor to this fake executable, never the installed OpenCode.
const RUNNER = join(
  import.meta.dirname,
  '../../fixtures/opencode-session-scenario.ts'
)
const AGENT = pathToFileURL(
  join(import.meta.dirname, '../../fixtures/fake-opencode-agent.ts')
).href

function scenario(t: TestContext, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'githuman-opencode-profile-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const log = join(dir, 'log')
  writeFileSync(log, '')
  writeFileSync(
    join(dir, 'opencode'),
    `#!${process.execPath}\nimport ${JSON.stringify(AGENT)}\n`,
    { mode: 0o755 }
  )
  const result = JSON.parse(
    execFileSync(process.execPath, [RUNNER], {
      env: {
        ...process.env,
        PATH: `${dir}${delimiter}${process.env.PATH ?? ''}`,
        FAKE_LOG: log,
        ...env
      },
      encoding: 'utf8',
      timeout: 15_000
    })
  ) as {
    beforeClose: AgentSessionInfo
    kind?: string
    events: AgentChatEnvelope[]
    retained: boolean
  }
  const calls = readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(
      line =>
        JSON.parse(line) as { type: string; value: Record<string, unknown> }
    )
  return { ...result, calls }
}

test('a trusted alias confirms its unique profile over preset env and preserves null launch', t => {
  const result = scenario(t, { FAKE_LAUNCH: '1' })
  assert.equal(result.kind, 'opencode')
  assert.equal(result.beforeClose.status, 'ready')
  assert.equal(result.beforeClose.autoApprove, false)
  const created = result.calls.find(call => call.type === 'new')
  assert.ok(created)
  const profile = created.value
  assert.match(
    String(profile.default_agent),
    /^githuman-validator-[a-f0-9]{32}$/
  )
  assert.equal(result.calls.filter(call => call.type === 'setting').length, 1)
  assert.equal(result.calls.filter(call => call.type === 'delete').length, 1)
})

const badRuntimeEnvironments: Record<string, string>[] = [
  { FAKE_NAME: 'Wrong' },
  { FAKE_VERSION: '2.2.5' },
  { FAKE_VERSION: '' },
  { FAKE_VERSION: 'broken' }
]
for (const env of badRuntimeEnvironments) {
  test(`bad runtime is rejected before session/new: ${JSON.stringify(env)}`, t => {
    const result = scenario(t, env)
    assert.equal(result.beforeClose.status, 'closed')
    assert.match(result.beforeClose.error ?? '', /Unsupported OpenCode runtime/)
    assert.equal(result.calls.length, 0)
  })
}
const badModeEnvironments: Record<string, string>[] = [
  { FAKE_MODE: 'absent' },
  { FAKE_MODE: 'githuman-validator' },
  { FAKE_MODE: 'githuman-validator-wrong' },
  { FAKE_LAUNCH: '1', FAKE_CHANGE: 'build' },
  { FAKE_LAUNCH: '1', FAKE_CHANGE: 'absent' },
  { FAKE_UPDATE: 'build' },
  { FAKE_UPDATE: 'absent' },
  { FAKE_PUBLIC_CHANGE: '1', FAKE_CHANGE: 'build' }
]
for (const env of badModeEnvironments) {
  test(`losing the nonce profile closes and deletes without prompt: ${JSON.stringify(env)}`, t => {
    const result = scenario(t, env)
    assert.equal(result.beforeClose.status, 'closed')
    assert.match(
      result.beforeClose.error ?? '',
      /did not confirm the validator profile/
    )
    assert.equal(result.calls.filter(call => call.type === 'delete').length, 1)
    assert.equal(result.calls.filter(call => call.type === 'prompt').length, 0)
  })
}

test('losing mode during work closes instead of returning ready', t => {
  const result = scenario(t, { FAKE_DURING: '1' })
  assert.equal(result.beforeClose.status, 'closed')
  assert.match(result.beforeClose.error ?? '', /did not confirm/)
  assert.equal(result.calls.filter(call => call.type === 'prompt').length, 1)
  const closed = result.events.findIndex(
    item => item.event.type === 'status' && item.event.status === 'closed'
  )
  assert.ok(closed >= 0)
  assert.equal(
    result.events
      .slice(closed + 1)
      .some(
        item => item.event.type === 'status' && item.event.status === 'ready'
      ),
    false
  )
})

test('debug retirement preserves history until actual close', t => {
  const result = scenario(t, { FAKE_RETIRE: '1' })
  assert.equal(result.retained, true)
  assert.equal(result.beforeClose.status, 'ready')
  assert.equal(result.calls.filter(call => call.type === 'delete').length, 1)
})

test('ordinary chats receive user config and do not delete their history', t => {
  const result = scenario(t, { FAKE_CHAT: '1' })
  assert.equal(result.beforeClose.status, 'ready')
  assert.deepEqual(result.calls.find(call => call.type === 'new')?.value, {
    default_agent: 'user-config'
  })
  assert.equal(result.calls.filter(call => call.type === 'delete').length, 0)
})

test('an overridden descriptor is rejected before spawning', t => {
  const result = scenario(t, { FAKE_OVERRIDE: '1' })
  assert.equal(result.beforeClose.status, 'closed')
  assert.match(result.beforeClose.error ?? '', /requires the trusted/)
  assert.deepEqual(result.calls, [])
})
