import { appendFileSync } from 'node:fs'
import { Readable, Writable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import * as acp from '@agentclientprotocol/sdk'

function configOptions(value = 'm1'): acp.SessionConfigOption[] {
  if (process.env.FAKE_CONFIG_DELAY === undefined) return []
  return [
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      currentValue: value,
      options: [
        { value: 'm1', name: 'First' },
        { value: 'm2', name: 'Second' }
      ]
    }
  ]
}

function record(event: string): void {
  appendFileSync(process.env.FAKE_LOG!, `${event}\n`)
}
record(`pid:${process.pid}`)
if (process.env.FAKE_IGNORE_TERM === '1') {
  process.on('SIGTERM', () => record('term'))
  setInterval(() => {}, 1_000)
}
const app = acp
  .agent({ name: 'deletable-agent' })
  .onRequest(acp.methods.agent.initialize, async () => {
    record('initialize')
    await delay(Number(process.env.FAKE_INIT_DELAY ?? 0))
    return {
      protocolVersion: acp.PROTOCOL_VERSION,
      agentCapabilities: {
        sessionCapabilities:
          process.env.FAKE_DELETE === 'unsupported' ? {} : { delete: {} }
      }
    }
  })
  .onRequest(acp.methods.agent.session.new, async () => {
    record('new')
    await delay(Number(process.env.FAKE_NEW_DELAY ?? 0))
    return { sessionId: 'delete-me', configOptions: configOptions() }
  })
  .onRequest(acp.methods.agent.session.setConfigOption, async ({ params }) => {
    record('config')
    await delay(Number(process.env.FAKE_CONFIG_DELAY ?? 0))
    record('configured')
    return { configOptions: configOptions(String(params.value)) }
  })
  .onRequest(acp.methods.agent.session.delete, async ({ params }) => {
    record(`delete:${params.sessionId}`)
    if (process.env.FAKE_DELETE === 'error') {
      throw new acp.RequestError(-32603, 'delete failed')
    }
    if (process.env.FAKE_DELETE === 'timeout') await new Promise(() => {})
    record('deleted')
    return {}
  })
const stream = acp.ndJsonStream(
  Writable.toWeb(process.stdout),
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- same stream, differing lib typings
  Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>
)
await app.connect(stream).closed
