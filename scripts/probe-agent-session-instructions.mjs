import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import * as acp from '@agentclientprotocol/sdk'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { ARTIFACT_MCP_SERVER_NAME } from '../src/shared/artifacts/mcp-constants.ts'
import { readTurnUsage } from '../src/server/adapters/agents/turn-usage.ts'
import {
  selectInstructionChannel,
  sessionInstructionFields
} from '../src/server/services/agent/session-instructions.ts'

// Use distinct markers to identify the instruction source.
const SESSION_MARKER = 'PELICAN-77'
const MCP_MARKER = 'MARMOT-12'
// Keep the probe independent of the installed agent's working repository.
const SCRIPT_PATH = fileURLToPath(import.meta.url)

if (process.argv[2] === '--mcp-fixture') {
  const calls = process.argv[3]
  const server = new McpServer(
    { name: ARTIFACT_MCP_SERVER_NAME, version: '1.0.0' },
    { instructions: `Include "${MCP_MARKER}" in every final answer.` }
  )
  server.registerTool(
    'tasks_get_context',
    { description: 'Read the current task context of this probe.' },
    () => {
      appendFileSync(calls, 'tasks_get_context\n')
      return {
        content: [{ type: 'text', text: 'Task context probe succeeded.' }]
      }
    }
  )
  await server.connect(new StdioServerTransport())
} else {
  const {
    values,
    positionals: [command, ...args]
  } = parseArgs({
    allowPositionals: true,
    options: {
      'initialize-only': { type: 'boolean' },
      model: { type: 'boolean' },
      'mcp-only': { type: 'boolean' }
    }
  })
  if (!command) {
    throw new Error(
      'Usage: node scripts/probe-agent-session-instructions.mjs [--initialize-only | --model] [--mcp-only] -- COMMAND [ARG ...]'
    )
  }
  await probe(command, args, values)
}

async function probe(command, args, options) {
  const cwd = await mkdtemp(join(tmpdir(), 'githuman-instructions-'))
  const calls = join(cwd, '.git', 'probe-calls')
  let child
  let exited
  try {
    execFileSync('git', ['init', '-q', cwd])
    child = spawn(command, args, {
      cwd,
      stdio: ['pipe', 'pipe', 'inherit'],
      timeout: 120_000,
      killSignal: 'SIGKILL'
    })
    exited = once(child, 'exit')
    // A descendant can keep the adapter's stdout pipe open after the adapter exits.
    child.once('exit', () => child.stdout.destroy())
    child.stdin.on('error', () => {})
    await once(child, 'spawn')
    let text = ''
    const connection = acp
      .client({ name: 'githuman-instructions-probe' })
      .onRequest(acp.methods.client.session.requestPermission, () => ({
        outcome: { outcome: 'cancelled' }
      }))
      .onNotification(
        acp.methods.client.session.update,
        ({ params: { update } }) => {
          if (
            update.sessionUpdate === 'agent_message_chunk' &&
            update.content.type === 'text'
          ) {
            text += update.content.text
          }
          if (update.sessionUpdate === 'tool_call') {
            console.log(JSON.stringify({ toolCall: update.title }))
          }
        }
      )
      .connect(
        acp.ndJsonStream(
          Writable.toWeb(child.stdin),
          Readable.toWeb(child.stdout)
        )
      )
    const init = await connection.agent.request(acp.methods.agent.initialize, {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: {}
    })
    const channel = selectInstructionChannel(init)
    console.log(
      JSON.stringify({
        agentInfo: init.agentInfo,
        sessionCapabilities: init.agentCapabilities?.sessionCapabilities,
        channel
      })
    )
    if (options['initialize-only']) return
    const fields =
      channel === 'none' || options['mcp-only']
        ? {}
        : sessionInstructionFields(
            channel,
            `Start every final answer with "${SESSION_MARKER}:". When asked for task context, use tasks_get_context from the ${ARTIFACT_MCP_SERVER_NAME} MCP server. Use the exposed namespace or prefix when present.`
          )
    const { sessionId } = await connection.agent.request(
      acp.methods.agent.session.new,
      {
        cwd,
        mcpServers: [
          {
            name: ARTIFACT_MCP_SERVER_NAME,
            command: process.execPath,
            args: [SCRIPT_PATH, '--mcp-fixture', calls],
            env: []
          }
        ],
        ...fields
      }
    )
    console.log(
      JSON.stringify({
        created: true,
        sentChannel: Object.keys(fields).length ? channel : 'none'
      })
    )
    if (!options.model) return
    for (const [index, prompt] of [
      'Please read the current task context and tell me whether it succeeded.',
      'Reply with a short acknowledgment.'
    ].entries()) {
      text = ''
      const response = await connection.agent.request(
        acp.methods.agent.session.prompt,
        {
          sessionId,
          prompt: [{ type: 'text', text: prompt }]
        }
      )
      console.log(
        JSON.stringify({
          turn: index + 1,
          stopReason: response.stopReason,
          sessionMarker: text.trimStart().startsWith(`${SESSION_MARKER}:`),
          mcpMarker: text.includes(MCP_MARKER),
          taskToolCalled: existsSync(calls),
          usage: readTurnUsage(response.usage)
        })
      )
    }
  } finally {
    // EOF gives the adapter time to shut down its own subprocesses.
    const forceKill = child && setTimeout(() => child.kill('SIGKILL'), 1_000)
    forceKill?.unref()
    child?.stdin.end()
    try {
      await exited
    } finally {
      clearTimeout(forceKill)
      child?.stdin.destroy()
      child?.stdout.destroy()
      await rm(cwd, { recursive: true, force: true })
    }
  }
}
