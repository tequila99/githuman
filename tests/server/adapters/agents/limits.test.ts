import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import {
  parseClaudeUsage,
  probeClaudeLimits
} from '../../../../src/server/adapters/agents/limits/claude.ts'
import {
  parseCodexRateLimits,
  probeCodexLimits
} from '../../../../src/server/adapters/agents/limits/codex.ts'
import {
  parseOpencodeUsage,
  probeOpencodeLimits
} from '../../../../src/server/adapters/agents/limits/opencode.ts'
import type { AgentPreset } from '../../../../src/shared/agents/types.ts'

// Codex app-server stand-in; a test replaces REPLY with its answer.
const CODEX_SERVER = `
const send = m => console.log(JSON.stringify(m))
let ready = false
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const m = JSON.parse(line)
  if (m.method === 'initialize') {
    send({ method: 'configWarning', params: {} })
    send({ id: 2, method: 'server/request' })
    send({ id: m.id, result: {} })
  }
  if (m.method === 'initialized') ready = true
  if (m.method === 'account/rateLimits/read') REPLY
})`
const NOW = Date.UTC(2026, 11, 28, 12)
const claude = (result: string, isError = false) =>
  JSON.stringify({ is_error: isError, result })

test('Claude 2.1.358: extra segments, a year in the date and advice lines', () => {
  const reading = parseClaudeUsage(
    claude(`You are currently using your subscription to power your Claude Code usage

Current session: 5% used · 56m of 5h · resets Dec 28, 8pm (Europe/Moscow)
Current week (all models): 4% used · day 3 of 7 · resets Jan 1, 2027, 7:30pm (Europe/Moscow)
Current week (Opus): 100% used · day 3 of 7 · resets Jan 1, 2027, 7pm (Europe/Moscow)

What's contributing to your usage?
  64%  Trim ~/CLAUDE.md · 12k tokens per request
  Top subagents: general-purpose 20%`),
    NOW
  )
  assert.deepEqual(reading, {
    reached: true,
    windows: [
      {
        id: 'Current session',
        kind: 'session',
        label: null,
        durationMinutes: null,
        usedPercent: 5,
        resetsAt: '2026-12-28T17:00:00.000Z',
        resetsText: null
      },
      {
        id: 'Current week (all models)',
        kind: 'week',
        label: null,
        durationMinutes: null,
        usedPercent: 4,
        resetsAt: '2027-01-01T16:30:00.000Z',
        resetsText: null
      },
      {
        id: 'Current week (Opus)',
        kind: 'week',
        label: 'Opus',
        durationMinutes: null,
        usedPercent: 100,
        resetsAt: '2027-01-01T16:00:00.000Z',
        resetsText: null
      }
    ]
  })
})

test('Claude 2.1.318: no middle segment; a date without a year is the nearest one', () => {
  const at = (text: string, now: number) =>
    parseClaudeUsage(
      claude(`Current session: 12.5% used · resets ${text}`),
      now
    )?.windows[0]
  assert.equal(
    at('Jan 1, 12am (UTC)', NOW)?.resetsAt,
    '2027-01-01T00:00:00.000Z'
  )
  assert.equal(
    at('Dec 31, 12pm (UTC)', Date.UTC(2027, 0, 1))?.resetsAt,
    '2026-12-31T12:00:00.000Z'
  )
  // The offset is the one after the clock change of that night.
  assert.equal(
    at('Mar 29, 2026, 4am (Europe/Berlin)', NOW)?.resetsAt,
    '2026-03-29T02:00:00.000Z'
  )
})

test('an unknown Claude reset time stays as text', () => {
  for (const text of [
    'soon',
    '8pm (Europe/Moscow)',
    'Feb 30, 2027, 8pm (UTC)',
    'Dec 28, 8pm (Mars/Base)',
    'Dec 28, 13pm (UTC)'
  ]) {
    const window = parseClaudeUsage(
      claude(`Current session: 1% used · resets ${text}`),
      NOW
    )?.windows[0]
    assert.equal(window?.resetsAt, null, text)
    assert.equal(window?.resetsText, text)
  }
})

test('Claude output without known limits is rejected', () => {
  const line = 'Current session: 1% used'
  for (const output of [
    '',
    '{',
    'null',
    claude(''),
    claude(line, true),
    JSON.stringify({ result: line }),
    claude('  64%  Trim CLAUDE.md')
  ]) {
    assert.equal(parseClaudeUsage(output, NOW), undefined, output)
  }
})

const limit = (extra: object = {}) => ({
  limitId: 'codex',
  limitName: null,
  primary: { usedPercent: 24, windowDurationMins: 300, resetsAt: 1798477768 },
  secondary: {
    usedPercent: 4,
    windowDurationMins: 10080,
    resetsAt: 1799064568
  },
  rateLimitReachedType: null,
  ...extra
})

test('Codex: limits by id win, and the account id is not copied', () => {
  const reading = parseCodexRateLimits({
    accountId: 'secret-account',
    rateLimits: limit({ primary: null }),
    rateLimitsByLimitId: {
      codex: limit(),
      spark: limit({
        limitName: 'Spark',
        primary: { usedPercent: 1, windowDurationMins: 90, resetsAt: null },
        secondary: null
      })
    }
  })
  assert.deepEqual(
    reading?.windows.map(w => [w.id, w.kind, w.label, w.resetsAt]),
    [
      ['codex:primary', 'session', null, '2026-12-28T17:09:28.000Z'],
      ['codex:secondary', 'week', null, '2027-01-04T12:09:28.000Z'],
      ['spark:primary', 'other', 'Spark', null]
    ]
  )
  assert.equal(reading?.reached, false)
  assert.doesNotMatch(JSON.stringify(reading), /secret-account/)
})

test('Codex: a spending cap can be reached with unused or missing windows', () => {
  for (const spendControlReached of [true, false, null]) {
    const reading = parseCodexRateLimits({
      rateLimitsByLimitId: { codex: limit({ spendControlReached }) }
    })
    assert.equal(reading?.reached, spendControlReached === true)
    assert.equal(reading?.windows.length, 2)
  }
  assert.deepEqual(
    parseCodexRateLimits({
      rateLimits: limit({
        primary: null,
        secondary: null,
        spendControlReached: true
      })
    }),
    { windows: [], reached: true }
  )
})

test('Codex: a reached limit without windows is still reported', () => {
  assert.deepEqual(
    parseCodexRateLimits({
      rateLimits: limit({
        primary: null,
        secondary: null,
        rateLimitReachedType: 'rate_limit_reached'
      })
    }),
    { windows: [], reached: true }
  )
})

test('Codex: the single limit is the fallback, and a reached limit is reported', () => {
  const reading = parseCodexRateLimits({
    rateLimitsByLimitId: null,
    rateLimits: limit({
      secondary: null,
      rateLimitReachedType: 'rate_limit_reached'
    })
  })
  assert.equal(reading?.windows.length, 1)
  assert.equal(reading?.reached, true)
  for (const value of [
    null,
    {},
    { rateLimits: limit({ primary: {}, secondary: 1 }) }
  ]) {
    assert.equal(parseCodexRateLimits(value), undefined)
  }
})

/** A preset whose PATH starts with a fake CLI. */
function fakeCli(t: TestContext, name: string, source: string): AgentPreset {
  const dir = mkdtempSync(join(tmpdir(), 'githuman-limits-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, name)
  writeFileSync(file, `#!${process.execPath}\n${source}`)
  chmodSync(file, 0o755)
  return {
    id: name,
    title: name,
    command: 'unused',
    args: [],
    autoApprovesEdits: false,
    env: { HOME: dir, PATH: `${dir}${delimiter}${process.env.PATH ?? ''}` }
  }
}
const live = () => new AbortController().signal

test('the Claude probe runs in the home directory without hooks and MCP servers', async t => {
  const preset = fakeCli(
    t,
    'claude',
    `const args = process.argv.slice(2)
const ok = process.cwd() === require('node:fs').realpathSync(process.env.HOME) &&
  args.includes('--strict-mcp-config') && args.includes('{"disableAllHooks":true}')
process.stdin.resume().on('end', () => console.log(JSON.stringify({
  is_error: !ok, result: 'Current session: 7% used' })))`
  )
  const reading = await probeClaudeLimits(preset, live())
  assert.equal(reading.windows[0]?.usedPercent, 7)
})

test('a probe rejects on a failure, an unknown format and a missing CLI', async t => {
  await assert.rejects(
    probeClaudeLimits(fakeCli(t, 'claude', 'process.exit(3)'), live())
  )
  await assert.rejects(
    probeClaudeLimits(fakeCli(t, 'claude', 'console.log("{}")'), live()),
    /Unknown format/
  )
  await assert.rejects(
    probeClaudeLimits(
      fakeCli(t, 'claude', 'console.log("x".repeat(2 * 1024 * 1024))'),
      live()
    ),
    /maxBuffer/
  )
  const controller = new AbortController()
  const pending = probeClaudeLimits(
    fakeCli(t, 'claude', 'setInterval(() => {}, 1000)'),
    controller.signal
  )
  setTimeout(() => controller.abort(), 50)
  await assert.rejects(pending, { name: 'AbortError' })
  const missing = fakeCli(t, 'other', '')
  await assert.rejects(
    probeCodexLimits({ ...missing, env: { PATH: missing.env!.HOME } }, live()),
    /not in PATH/
  )
})

test('the Codex probe completes the handshake and ignores other messages', async t => {
  const preset = fakeCli(
    t,
    'codex',
    CODEX_SERVER.replace(
      'REPLY',
      `send(ready ? { id: m.id, result: { accountId: 'x', rateLimits: ${JSON.stringify(limit())} } } : { id: m.id, error: {} })`
    )
  )
  const reading = await probeCodexLimits(preset, live())
  assert.deepEqual(
    reading.windows.map(w => w.usedPercent),
    [24, 4]
  )
})

test('the Codex probe rejects on an error answer, an exit, large output and an abort', async t => {
  const answer = (reply: string) =>
    fakeCli(t, 'codex', CODEX_SERVER.replace('REPLY', reply))
  await assert.rejects(
    probeCodexLimits(answer('send({ id: m.id, error: { code: 1 } })'), live()),
    /returned an error/
  )
  await assert.rejects(
    probeCodexLimits(answer('process.exit(1)'), live()),
    /exited/
  )
  await assert.rejects(
    probeCodexLimits(
      answer('process.stdout.write("x".repeat(2 * 1024 * 1024))'),
      live()
    ),
    /too much output/
  )
  const controller = new AbortController()
  const pending = probeCodexLimits(answer('void 0'), controller.signal)
  setTimeout(() => controller.abort(), 50)
  await assert.rejects(pending, /stopped/)
})

const meter = (percent: number, limited = false) => ({
  percent,
  limited,
  resetsAt: 1798479765000
})
const opencode = JSON.stringify({
  data: {
    workspace: { id: 'secret-workspace', name: 'Secret' },
    go: { rolling: meter(6), weekly: meter(2), monthly: meter(60, true) },
    budgets: []
  }
})

test('OpenCode: the Go meters are read without the workspace data', () => {
  const reading = parseOpencodeUsage(opencode)
  assert.deepEqual(
    reading?.windows.map(w => [w.kind, w.usedPercent, w.resetsAt]),
    [
      ['session', 6, '2026-12-28T17:42:45.000Z'],
      ['week', 2, '2026-12-28T17:42:45.000Z'],
      ['month', 60, '2026-12-28T17:42:45.000Z']
    ]
  )
  assert.equal(reading?.reached, true)
  assert.doesNotMatch(JSON.stringify(reading), /secret/i)
  for (const output of ['', '{', '{"data":null}', '{"data":{"budgets":[]}}']) {
    assert.equal(parseOpencodeUsage(output), undefined, output)
  }
})

test('the OpenCode probe asks a private server', async t => {
  const preset = fakeCli(
    t,
    'opencode',
    `if (process.argv.includes('--standalone')) console.log(${JSON.stringify(opencode)})`
  )
  const reading = await probeOpencodeLimits(preset, live())
  assert.equal(reading.windows.length, 3)
})
