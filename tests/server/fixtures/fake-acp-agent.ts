// A minimal ACP agent over stdio for tests. Behaviour is chosen by the prompt text:
//   "edit"   → tool call with a diff, asks permission, completes or fails by the answer
//   "slow"   → streams chunks until cancelled
//   "crash"  → exits abruptly mid-turn
//   "reconfig" → the agent adds a "turbo" setting on its own (config_option_update)
//   "askfail" → asks permission, then fails the turn without waiting for the answer
//   "mcp-key" → the artifact key from the MCP server environment of session/new
//   "history" → how many prompts this process has handled, this one included
//   "commands-update" → replaces the slash command list (FAKE_COMMANDS=1) with one command
//   "commands-repeat" → sends the current slash command list again, unchanged
//   "cost:<total>[:fail|:bad-quota|:wait|:cancel]" → reports usage, then ends the turn (wait: after a cancel)
//   "echo:*" → anything else replies with the concatenated text of all prompt blocks
// Launch templates (ADR 0136):
//   FAKE_LEVELS="low,high"      → a thought_level setting that the agent lists and accepts
//   FAKE_LEVELS_M2="medium"     → levels offered while the model is m2 (they replace FAKE_LEVELS)
//   FAKE_IGNORE_MODEL=1         → the agent accepts a model change but keeps the old model
//   FAKE_REFUSE_LEVEL=1         → the agent refuses to set the level
//   FAKE_REFUSE_MODEL=m2        → the agent refuses to switch to this model
// Slash commands (ADR 0176):
//   FAKE_COMMANDS=1             → announces the slash commands right after session/new
// Chat clear (ADR 0163):
//   FAKE_STARTS_FILE=path       → counts the processes started with this file
//   FAKE_REFUSE_MODEL_LATER=1   → with FAKE_STARTS_FILE, later processes refuse a model change
import { readFileSync, writeFileSync } from 'node:fs'
import { Readable, Writable } from 'node:stream'
import * as acp from '@agentclientprotocol/sdk'

const embeddedContext = process.env.FAKE_EMBEDDED !== '0'
const image = process.env.FAKE_IMAGE !== '0'
const cancelled = new Set<string>()
let prompts = 0
const startsFile = process.env.FAKE_STARTS_FILE
let starts = 1
if (startsFile) {
  try {
    starts = Number(readFileSync(startsFile, 'utf-8')) + 1
  } catch {
    // The first process creates the file.
  }
  writeFileSync(startsFile, String(starts))
}

let commands = [
  { name: 'usage', description: 'Show usage' },
  { name: 'review', description: 'Review changes', input: { hint: 'path' } }
]

// Session settings (ACP configOptions): a grouped select and a boolean.
const settings = { model: 'm1', fast: false, mode: 'agent', level: '' }
settings.level = (process.env.FAKE_LEVELS ?? '').split(',')[0] ?? ''

/** Levels that the agent lists now; they can depend on the model. */
function levels(): string[] {
  const list =
    settings.model === 'm2' && process.env.FAKE_LEVELS_M2 !== undefined
      ? process.env.FAKE_LEVELS_M2
      : (process.env.FAKE_LEVELS ?? '')
  return list.split(',').filter(Boolean)
}
const withMode = process.env.FAKE_MODE === '1'
let withTurbo = false
function configOptions(): acp.SessionConfigOption[] {
  return [
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      currentValue: settings.model,
      options: [
        {
          group: 'g1',
          name: 'Group one',
          options: [
            { value: 'm1', name: 'Model 1' },
            { value: 'm2', name: 'Model 2', description: 'second' }
          ]
        },
        {
          group: 'g2',
          name: 'Group two',
          options: [{ value: 'm3', name: 'Model 3' }]
        }
      ]
    },
    {
      id: 'fast',
      name: 'Fast',
      type: 'boolean',
      currentValue: settings.fast
    },
    ...((process.env.FAKE_LEVELS !== undefined ||
      process.env.FAKE_LEVELS_M2 !== undefined) &&
    !(settings.model === 'm2' && process.env.FAKE_NO_LEVEL_M2 === '1')
      ? [
          {
            id: 'reasoning_effort',
            name: 'Reasoning effort',
            category: 'thought_level',
            type: 'select' as const,
            currentValue: levels().includes(settings.level)
              ? settings.level
              : (levels()[0] ?? ''),
            options: levels().map(value => ({ value, name: value }))
          }
        ]
      : []),
    ...(process.env.FAKE_THOUGHT_LEVEL
      ? [
          {
            id: 'reasoning_effort',
            name: 'Reasoning effort',
            category: 'thought_level',
            type: 'select' as const,
            currentValue: process.env.FAKE_THOUGHT_LEVEL,
            options: [{ value: process.env.FAKE_THOUGHT_LEVEL, name: 'High' }]
          }
        ]
      : []),
    ...(withTurbo
      ? [
          {
            id: 'turbo',
            name: 'Turbo',
            type: 'boolean' as const,
            currentValue: false
          }
        ]
      : []),
    ...(withMode
      ? [
          {
            id: 'mode',
            name: 'Mode',
            category: 'mode',
            type: 'select' as const,
            currentValue: settings.mode,
            options: ['agent', 'plan', 'ask'].map(value => ({
              value,
              name: value.charAt(0).toUpperCase() + value.slice(1)
            }))
          }
        ]
      : [])
  ]
}

// `ctx.request(...)` of the agent side reaches the client; see the SDK's agent example.
let mcpServerNames: string[] = []
let mcpKey = ''
const app = acp
  .agent({ name: 'fake-agent' })
  .onRequest(acp.methods.agent.initialize, () => ({
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: { promptCapabilities: { embeddedContext, image } }
  }))
  .onRequest(acp.methods.agent.session.new, ({ params, client }) => {
    mcpServerNames = params.mcpServers.map(server => server.name)
    mcpKey =
      params.mcpServers
        .flatMap(server => ('env' in server ? server.env : []))
        .find(entry => entry.name === 'GITHUMAN_AGENT_KEY')?.value ?? ''
    if (process.env.FAKE_COMMANDS === '1') {
      // The update follows the response, as real agents send it.
      setTimeout(() => {
        void client.notify(acp.methods.client.session.update, {
          sessionId: 'fake-session',
          update: {
            sessionUpdate: 'available_commands_update',
            availableCommands: commands
          }
        })
      }, 10)
    }
    return { sessionId: 'fake-session', configOptions: configOptions() }
  })
  .onRequest(acp.methods.agent.session.setConfigOption, ctx => {
    if (ctx.params.configId === 'fail') {
      throw new acp.RequestError(-32602, 'agent refused')
    }
    if (
      ctx.params.configId === 'model' &&
      ctx.params.value === process.env.FAKE_REFUSE_MODEL
    ) {
      throw new acp.RequestError(-32602, 'model refused')
    }
    if (
      ctx.params.configId === 'model' &&
      process.env.FAKE_REFUSE_MODEL_LATER === '1' &&
      starts > 1
    ) {
      throw new acp.RequestError(-32602, 'model refused later')
    }
    if (ctx.params.configId === 'model') {
      if (
        process.env.FAKE_IGNORE_MODEL !== '1' &&
        !(starts > 1 && process.env.FAKE_IGNORE_MODEL_LATER === '1')
      ) {
        settings.model = String(ctx.params.value)
      }
    } else if (ctx.params.configId === 'reasoning_effort') {
      if (
        process.env.FAKE_REFUSE_LEVEL === '1' ||
        process.env.FAKE_FORBID_SET_LEVEL === '1'
      ) {
        throw new acp.RequestError(-32602, 'level refused')
      }
      settings.level = String(ctx.params.value)
    } else if (ctx.params.configId === 'mode') {
      settings.mode = String(ctx.params.value)
    } else if (ctx.params.configId === 'fast') {
      settings.fast = ctx.params.value === true
    }
    return { configOptions: configOptions() }
  })
  .onNotification(acp.methods.agent.session.cancel, ctx => {
    cancelled.add(ctx.params.sessionId)
  })
  .onRequest(acp.methods.agent.session.prompt, async ctx => {
    prompts++
    const { sessionId, prompt } = ctx.params
    const text = prompt
      .map(block =>
        block.type === 'text'
          ? block.text
          : block.type === 'resource' && 'text' in block.resource
            ? block.resource.text
            : block.type === 'resource'
              ? `blob:${block.resource.uri}`
              : block.type === 'resource_link'
                ? `link:${block.uri}`
                : block.type === 'image'
                  ? `image:${block.mimeType}:${block.data}`
                  : ''
      )
      .join('\n')
    const say = (t: string) =>
      ctx.client.notify(acp.methods.client.session.update, {
        sessionId,
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: t }
        }
      })

    if (process.env.FAKE_ECHO_PAYLOAD === '1') {
      await say(JSON.stringify({ prompt, mcpServerNames }))
      return { stopReason: 'end_turn' }
    }
    const firstBlock = prompt[0]
    if (firstBlock?.type === 'text' && firstBlock.text === 'mcp-server-names') {
      await say(JSON.stringify(mcpServerNames))
      return { stopReason: 'end_turn' }
    }
    if (text === 'billing-usage') {
      return {
        stopReason: 'end_turn',
        usage: {
          totalTokens: 60,
          inputTokens: 20,
          outputTokens: 10,
          cachedReadTokens: 30,
          thoughtTokens: 4,
          _meta: { privateValue: 'must not escape' }
        }
      }
    }
    if (text.startsWith('cost:')) {
      const [, total, mode] = text.split(':')
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId,
        update: {
          sessionUpdate: 'usage_update',
          used: 1500,
          size: 200000,
          cost: { amount: Number(total), currency: 'USD' }
        }
      })
      if (mode === 'fail') throw new acp.RequestError(-32603, 'turn failed')
      if (mode === 'wait') {
        while (!cancelled.has(sessionId)) {
          await new Promise(resolve => setTimeout(resolve, 10))
        }
      }
      const count = {
        totalTokens: 60,
        inputTokens: 20,
        cachedInputTokens: 30,
        cacheWriteInputTokens: 0,
        outputTokens: mode === 'bad-quota' ? 'many' : 10,
        reasoningOutputTokens: 0
      }
      const model = mode === 'cancel' ? `m1-${mcpKey}` : 'm1'
      return {
        stopReason:
          cancelled.delete(sessionId) || mode === 'cancel'
            ? 'cancelled'
            : 'end_turn',
        usage: { totalTokens: 60, inputTokens: 20, outputTokens: 10 },
        _meta: {
          quota: { model_usage: [{ model, token_count: count }] }
        }
      }
    }
    if (text.startsWith('json-preview:')) {
      const output = JSON.stringify({
        marker: text,
        html: '<img src=x onerror="alert(1)">',
        items: [1, 2, 3]
      })
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId,
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'json-preview',
          title: 'JSON preview tool',
          kind: 'execute',
          status: 'completed',
          content: [
            { type: 'content', content: { type: 'text', text: output } }
          ],
          rawOutput: { result: { content: [{ type: 'text', text: output }] } }
        }
      })
      return { stopReason: 'end_turn' }
    }
    if (text.startsWith('crash')) {
      await say('about to crash')
      process.exit(3)
    }
    if (text.startsWith('commands-')) {
      if (text.startsWith('commands-update')) {
        commands = [{ name: 'compact', description: 'Compact the chat' }]
      }
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId,
        update: {
          sessionUpdate: 'available_commands_update',
          availableCommands: commands
        }
      })
      return { stopReason: 'end_turn' }
    }
    if (text.startsWith('reconfig')) {
      withTurbo = true
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId,
        update: {
          sessionUpdate: 'config_option_update',
          configOptions: configOptions()
        }
      })
      return { stopReason: 'end_turn' }
    }
    if (text.startsWith('slow')) {
      for (let i = 0; i < 200 && !cancelled.has(sessionId); i++) {
        await say(`tick ${i} `)
        await new Promise(resolve => setTimeout(resolve, 25))
      }
      return {
        stopReason: cancelled.delete(sessionId) ? 'cancelled' : 'end_turn'
      }
    }
    // An inbox delivery starts with server text, so the marker can be anywhere.
    if (text.includes('fail-turn')) {
      throw new acp.RequestError(-32603, 'turn failed')
    }
    if (text.startsWith('askfail')) {
      void ctx.client
        .request(acp.methods.client.session.requestPermission, {
          sessionId,
          toolCall: { toolCallId: 't2', title: 'Run it' },
          options: [{ optionId: 'allow', name: 'Yes', kind: 'allow_once' }]
        })
        .catch(() => undefined)
      await new Promise(resolve => setTimeout(resolve, 50))
      throw new acp.RequestError(-32603, 'boom')
    }
    if (text.startsWith('edit')) {
      const toolCall = {
        toolCallId: 't1',
        title: 'Write a.txt',
        kind: 'edit' as const,
        status: 'pending' as const,
        locations: [{ path: '/repo/a.txt' }],
        content: [
          {
            type: 'diff' as const,
            path: '/repo/a.txt',
            oldText: null,
            newText: 'hi'
          }
        ]
      }
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId,
        update: { sessionUpdate: 'tool_call', ...toolCall }
      })
      const answer = await ctx.client.request<acp.RequestPermissionResponse>(
        acp.methods.client.session.requestPermission,
        {
          sessionId,
          toolCall,
          options: [
            { optionId: 'allow', name: 'Yes', kind: 'allow_once' },
            { optionId: 'reject', name: 'No', kind: 'reject_once' }
          ]
        }
      )
      const allowed =
        answer.outcome.outcome === 'selected' &&
        answer.outcome.optionId === 'allow'
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId,
        update: {
          sessionUpdate: 'tool_call_update',
          toolCallId: 't1',
          status: allowed ? 'completed' : 'failed'
        }
      })
      await say(allowed ? 'edited' : 'blocked')
      return { stopReason: 'end_turn' }
    }
    if (text.startsWith('settings')) {
      await say(`model:${settings.model} fast:${settings.fast}`)
      return { stopReason: 'end_turn' }
    }
    if (text.startsWith('mcp-key')) {
      await say(`mcp-key:${mcpKey}`)
      return { stopReason: 'end_turn' }
    }
    if (text.startsWith('history')) {
      await say(`history:${prompts}`)
      return { stopReason: 'end_turn' }
    }
    if (text.startsWith('pid')) {
      await say(`pid:${process.pid}`)
      return { stopReason: 'end_turn' }
    }
    await say(`echo:${text}`)
    return { stopReason: 'end_turn' }
  })

const stream = acp.ndJsonStream(
  Writable.toWeb(process.stdout),
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- same stream, differing lib typings
  Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>
)
await app.connect(stream).closed
