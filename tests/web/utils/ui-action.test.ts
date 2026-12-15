import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildUiAction } from '@/utils/ui-action'

test('UI action preserves metadata and includes a model only when requested', () => {
  const payload = {
    surfaceId: 'form',
    name: 'submit',
    sourceComponentId: 'button',
    timestamp: 'now',
    context: { answer: 42 },
    metadata: { origin: 'form' },
    userMessage: '  Send answer  ',
    dataModel: { private: true }
  }
  const result = buildUiAction(payload, 7, false, name => `Action: ${name}`)
  assert.equal(result.text, 'Send answer')
  assert.equal(result.context.revision, 7)
  assert.deepEqual(result.context.metadata, payload.metadata)
  assert.equal('dataModel' in result.context, false)
  assert.deepEqual(
    buildUiAction(payload, 7, true, String).context.dataModel,
    payload.dataModel
  )
  assert.equal(
    buildUiAction(
      { ...payload, userMessage: ' ' },
      7,
      false,
      name => `Action: ${name}`
    ).text,
    'Action: submit'
  )
})
