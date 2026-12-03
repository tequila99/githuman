import { spawn } from 'node:child_process'
import { Readable, Writable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import type { TestContext } from 'node:test'
import * as acp from '@agentclientprotocol/sdk'

export function realClient(
  t: TestContext,
  command: string,
  cwd: string,
  env: Record<string, string>,
  permission: (
    request: acp.RequestPermissionRequest
  ) => acp.RequestPermissionResponse = () => ({
    outcome: { outcome: 'cancelled' }
  })
) {
  const child = spawn(command, ['acp'], {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe']
  })
  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', (text: string) => {
    stderr = (stderr + text).slice(-2000)
  })
  const updates: acp.SessionUpdate[] = []
  const permissions: acp.RequestPermissionRequest[] = []
  const connection = acp
    .client({ name: 'githuman-opencode-check' })
    .onNotification(acp.methods.client.session.update, ({ params }) => {
      updates.push(params.update)
    })
    .onRequest(acp.methods.client.session.requestPermission, ({ params }) => {
      permissions.push(params)
      return permission(params)
    })
    .connect(
      acp.ndJsonStream(
        Writable.toWeb(child.stdin),
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- same stream, differing lib typings
        Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>
      )
    )
  const sessions = new Set<string>()
  t.after(async () => {
    const timer = new AbortController()
    try {
      await Promise.race([
        Promise.all(
          [...sessions].map(sessionId =>
            connection.agent.request(acp.methods.agent.session.delete, {
              sessionId
            })
          )
        ),
        delay(2000, undefined, { signal: timer.signal, ref: false })
      ])
    } catch {
      // Cleanup must terminate the runtime even if session deletion fails.
    } finally {
      timer.abort()
      connection.close()
      child.kill('SIGKILL')
    }
  })
  return {
    connection,
    updates,
    permissions,
    stderr: () => stderr,
    async newSession(mcpServers: acp.McpServer[] = []) {
      const created = await connection.agent.request(
        acp.methods.agent.session.new,
        { cwd, mcpServers }
      )
      sessions.add(created.sessionId)
      return created
    },
    async deleteSession(sessionId: string) {
      await connection.agent.request(acp.methods.agent.session.delete, {
        sessionId
      })
      sessions.delete(sessionId)
    }
  }
}
