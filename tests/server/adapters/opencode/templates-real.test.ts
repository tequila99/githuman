import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTestDatabase } from '../../../../src/server/db/index.ts'
import { AgentSession } from '../../../../src/server/services/agent/agent-session.ts'
import { createSessionRegistry } from '../../../../src/server/services/agent/session-registry.ts'
import { AgentCapabilitiesService } from '../../../../src/server/services/agent-capabilities.service.ts'
import { AgentTemplateService } from '../../../../src/server/services/agent-template.service.ts'

// Probe settings without sending prompts or consuming provider tokens.
const OPENCODE_COMMAND = process.env.GITHUMAN_OPENCODE_COMMAND

test(
  'real OpenCode probes its model catalog and starts a template without a level',
  {
    skip: !OPENCODE_COMMAND,
    timeout: 120_000
  },
  async t => {
    const db = createTestDatabase()
    t.after(() => db.close())
    const preset = {
      id: 'opencode',
      title: 'OpenCode',
      command: OPENCODE_COMMAND!,
      args: ['acp'],
      autoApprovesEdits: true
    }
    const registry = createSessionRegistry({
      presets: [preset],
      repositoryPath: process.cwd()
    })
    t.after(() => registry.closeAll())
    const capabilities = new AgentCapabilitiesService(db)
    capabilities.attach({
      presets: () => registry.listPresets(),
      openProbe: id => registry.openProbe(id)
    })
    const catalog = await capabilities.refresh('opencode')
    t.diagnostic(
      `Models: ${catalog.models.length}; probed: ${catalog.models.filter(item => item.levels !== null).length}`
    )
    const model = catalog.models.find(item => item.levels?.length === 0)
    assert.ok(model, 'the installed runtime must offer a model without levels')
    const templates = new AgentTemplateService(db, () => registry.listPresets())
    const template = templates.create({
      name: 'No level smoke',
      presetId: 'opencode',
      modelId: model.value,
      level: null
    })
    const session = new AgentSession({
      preset,
      name: template.name,
      cwd: process.cwd(),
      deleteOnClose: true,
      launch: templates.resolve(template.id, template.revision)
    })
    t.after(() => session.close())
    await session.start()
    assert.equal(session.status, 'ready', session.info().error ?? '')
    assert.equal(
      session.state().config.find(option => option.category === 'model')
        ?.currentValue,
      model.value
    )
    assert.equal(session.info().autoApprove, false)
    session.close()
  }
)
