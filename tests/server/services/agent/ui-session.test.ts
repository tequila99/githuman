import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AgentSession } from '../../../../src/server/services/agent/agent-session.ts'
import { A2UI_BASIC_CATALOG_ID } from '../../../../src/shared/a2ui/constants.ts'
const options = {
  preset: {
    id: 'test',
    title: 'Test',
    command: process.execPath,
    args: [],
    autoApprovesEdits: false
  },
  name: 'Test',
  cwd: process.cwd(),
  bufferLimit: 1
}
const create = {
  messages: [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 's',
        catalogId: A2UI_BASIC_CATALOG_ID,
        sendDataModel: false,
        components: [
          {
            id: 'root',
            component: 'Button',
            child: 'text',
            action: { event: { name: 'go', context: {} } }
          },
          { id: 'text', component: 'Text', text: 'Go' }
        ]
      }
    }
  ]
}
test('session emits UI, retains snapshots after eviction and validates actions', async () => {
  const session = new AgentSession(options)
  try {
    const result = await session.renderUi(create)
    assert.ok(result.applied)
    const action = {
      kind: 'ui-action' as const,
      surfaceId: 's',
      revision: result.revision,
      name: 'go',
      sourceComponentId: 'root',
      timestamp: new Date().toISOString(),
      context: {}
    }
    session.validateUiActions([action])
    assert.throws(() =>
      session.validateUiActions([{ ...action, name: 'other' }])
    )
    assert.throws(() =>
      session.validateUiActions([{ ...action, dataModel: {} }])
    )
    assert.throws(() => session.validateUiActions([action, action]))
    assert.throws(
      () => session.validateUiActions([{ ...action, revision: 999 }]),
      { code: 'GHT_AGENT_UI_STALE', statusCode: 409 }
    )
    session.setBusWakeState(true)
    assert.equal(
      session.replay(0).envelopes.some(e => e.event.type === 'ui'),
      false
    )
    assert.equal(session.state().uiSurfaces.length, 1)
    assert.equal(
      (
        await session.renderUi({
          messages: [{ version: '1.0', deleteSurface: { surfaceId: 's' } }]
        })
      ).applied,
      true
    )
    assert.throws(() => session.validateUiActions([action]), {
      code: 'GHT_AGENT_UI_STALE'
    })
  } finally {
    session.close()
  }
  assert.deepEqual(session.state().uiSurfaces, [])
})
test('service sessions reject UI and revoked access cannot commit', async () => {
  const special = new AgentSession({ ...options, kind: 'wiki' })
  await assert.rejects(special.renderUi(create))
  special.close()
  const session = new AgentSession(options)
  await assert.rejects(
    session.renderUi(create, () => {
      throw new Error('revoked')
    })
  )
  assert.deepEqual(session.state().uiSurfaces, [])
  session.close()
})
