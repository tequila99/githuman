import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import * as acp from '@agentclientprotocol/sdk'

// Real runtime checks are opt-in and never send a prompt to a paid model.
const OPENCODE_COMMAND = process.env.GITHUMAN_OPENCODE_COMMAND

test(
  'real OpenCode exposes chat settings and deletes its service session',
  {
    skip: !OPENCODE_COMMAND,
    timeout: 60_000
  },
  async t => {
    const cwd = mkdtempSync(join(tmpdir(), 'githuman-opencode-real-'))
    t.after(() => rmSync(cwd, { recursive: true, force: true }))
    const child = spawn(OPENCODE_COMMAND!, ['acp'], {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    child.stderr.resume()
    const stream = acp.ndJsonStream(
      Writable.toWeb(child.stdin),
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- same stream, differing lib typings
      Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>
    )
    const connection = acp.client({ name: 'githuman-smoke' }).connect(stream)
    let sessionId: string | undefined
    t.after(async () => {
      const timer = new AbortController()
      try {
        if (sessionId) {
          await Promise.race([
            connection.agent.request(acp.methods.agent.session.delete, {
              sessionId
            }),
            delay(2_000, undefined, { signal: timer.signal, ref: false })
          ])
        }
      } catch {
        // Failed deletion must not retain the real runtime process.
      } finally {
        timer.abort()
        connection.close()
        child.kill('SIGKILL')
      }
    })
    const init = await connection.agent.request(acp.methods.agent.initialize, {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: {}
    })
    assert.equal(init.agentInfo?.name, 'OpenCode')
    assert.ok(init.agentCapabilities?.sessionCapabilities?.delete)
    const created = await connection.agent.request(
      acp.methods.agent.session.new,
      { cwd, mcpServers: [] }
    )
    sessionId = created.sessionId
    assert.ok(
      created.configOptions?.some(option => option.category === 'model')
    )
    await connection.agent.request(acp.methods.agent.session.delete, {
      sessionId
    })
    const listed = await connection.agent.request(
      acp.methods.agent.session.list,
      { cwd }
    )
    assert.ok(!listed.sessions.some(session => session.sessionId === sessionId))
    sessionId = undefined
  }
)
