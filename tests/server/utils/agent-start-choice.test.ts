import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  agentStartChoiceIssue,
  assertArtifactStartChoice
} from '../../../src/server/utils/agent-start-choice.ts'

test('agentStartChoiceIssue accepts one complete choice', () => {
  assert.equal(agentStartChoiceIssue({ presetId: 'pi' }), undefined)
  assert.equal(
    agentStartChoiceIssue({ templateId: 't', templateRevision: 1 }),
    undefined
  )
})

test('agentStartChoiceIssue names the broken rule', () => {
  assert.equal(agentStartChoiceIssue({}), 'exclusive')
  assert.equal(
    agentStartChoiceIssue({ presetId: 'pi', templateId: 't' }),
    'exclusive'
  )
  assert.equal(agentStartChoiceIssue({ templateId: 't' }), 'missingRevision')
  assert.equal(
    agentStartChoiceIssue({ presetId: 'pi', templateRevision: 1 }),
    'missingTemplate'
  )
})

test('assertArtifactStartChoice keeps the artifact error texts', () => {
  assert.throws(() => assertArtifactStartChoice({}), {
    statusCode: 400,
    message: 'Give either presetId or templateId.'
  })
  assert.throws(() => assertArtifactStartChoice({ templateId: 't' }), {
    statusCode: 400,
    message: 'templateId and templateRevision go together.'
  })
  assert.doesNotThrow(() => assertArtifactStartChoice({ presetId: 'pi' }))
})
