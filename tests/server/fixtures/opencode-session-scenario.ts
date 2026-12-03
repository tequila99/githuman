import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { createSessionRegistry } from '../../../src/server/services/agent/session-registry.ts'
import { localOpencodeLaunch } from '../../../src/server/adapters/opencode/launch.ts'

const launch = localOpencodeLaunch()
const registry = createSessionRegistry({
  presets: [
    {
      id: process.env.FAKE_ID ?? 'alias',
      title: 'Fixture',
      ...launch,
      ...(process.env.FAKE_OVERRIDE ? { args: ['bad'] } : {}),
      env: {
        OPENCODE_CONFIG_CONTENT: JSON.stringify({
          default_agent: 'user-config'
        })
      },
      autoApprovesEdits: true
    }
  ],
  repositoryPath: process.cwd()
})
const isChat = process.env.FAKE_CHAT === '1'
const session = registry.create(
  process.env.FAKE_ID ?? 'alias',
  null,
  undefined,
  undefined,
  isChat ? undefined : () => ({ allow: false, reason: 'fixture' }),
  isChat ? undefined : 'validation',
  process.env.FAKE_LAUNCH
    ? {
        templateId: 'test',
        templateRevision: 1,
        presetId: 'alias',
        modelId: 'm2',
        level: null
      }
    : undefined
)
const deadline = Date.now() + 8_000
while (session.status === 'starting') {
  if (Date.now() > deadline) throw new Error('fixture start timeout')
  await delay(10)
}
let retained = false
if (process.env.FAKE_RETIRE && session.status === 'ready') {
  registry.retire(session.id)
  await delay(50)
  retained = !readFileSync(process.env.FAKE_LOG!, 'utf8').includes('"delete"')
}
if (process.env.FAKE_DURING && session.status === 'ready') {
  session.prompt([{ type: 'text', text: 'fixture' }], { text: 'fixture' })
}
if (process.env.FAKE_PUBLIC_CHANGE && session.status === 'ready') {
  await session.setConfig('model', 'm2').catch(() => {})
}
if (process.env.FAKE_UPDATE || process.env.FAKE_DURING) await delay(250)
const beforeClose = session.info()
const kind = session.trustedLaunchKind
const events = session.replay(0).envelopes
session.close()
session.close()
await delay(100)
registry.closeAll()
process.stdout.write(JSON.stringify({ beforeClose, kind, events, retained }))
