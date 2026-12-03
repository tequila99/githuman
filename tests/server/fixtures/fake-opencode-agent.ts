import { appendFileSync } from 'node:fs'
import { Readable, Writable } from 'node:stream'
import * as acp from '@agentclientprotocol/sdk'

function record(type: string, value: unknown = null) {
  appendFileSync(process.env.FAKE_LOG!, `${JSON.stringify({ type, value })}\n`)
}
const profile = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? '{}')
let model = 'm1'
let mode = profile.default_agent ?? 'build'
function config(): acp.SessionConfigOption[] {
  return [
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      currentValue: model,
      options: ['m1', 'm2'].map(value => ({ value, name: value }))
    },
    ...(mode === 'absent'
      ? []
      : [
          {
            id: 'mode',
            name: 'Mode',
            category: 'mode',
            type: 'select' as const,
            currentValue: mode,
            options: [mode, 'build'].map(value => ({ value, name: value }))
          }
        ])
  ]
}
const app = acp
  .agent({ name: 'fake-opencode' })
  .onRequest(acp.methods.agent.initialize, () => ({
    protocolVersion: acp.PROTOCOL_VERSION,
    agentInfo: {
      name: process.env.FAKE_NAME ?? 'OpenCode',
      version: process.env.FAKE_VERSION ?? '2.4.4'
    },
    agentCapabilities: { sessionCapabilities: { delete: {} } }
  }))
  .onRequest(acp.methods.agent.session.new, ctx => {
    record('new', profile)
    mode = process.env.FAKE_MODE ?? mode
    if (process.env.FAKE_UPDATE) {
      setTimeout(() => {
        mode = process.env.FAKE_UPDATE!
        void ctx.client.notify(acp.methods.client.session.update, {
          sessionId: 'fake',
          update: {
            sessionUpdate: 'config_option_update',
            configOptions: config()
          }
        })
      }, 100)
    }
    return { sessionId: 'fake', configOptions: config() }
  })
  .onRequest(acp.methods.agent.session.setConfigOption, ({ params }) => {
    record('setting', params)
    if (params.configId === 'model') model = String(params.value)
    if (process.env.FAKE_CHANGE) mode = process.env.FAKE_CHANGE
    return { configOptions: config() }
  })
  .onRequest(acp.methods.agent.session.prompt, async ctx => {
    record('prompt')
    if (process.env.FAKE_DURING) {
      mode = 'build'
      await ctx.client.notify(acp.methods.client.session.update, {
        sessionId: 'fake',
        update: {
          sessionUpdate: 'config_option_update',
          configOptions: config()
        }
      })
    }
    return { stopReason: 'end_turn' }
  })
  .onRequest(acp.methods.agent.session.delete, () => {
    record('delete')
    return {}
  })
const stream = acp.ndJsonStream(
  Writable.toWeb(process.stdout),
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- same stream, differing lib typings
  Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>
)
await app.connect(stream).closed
