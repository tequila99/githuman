import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ARTIFACT_ACTION_STATES,
  ARTIFACT_VALIDATION_STATES
} from '../../../src/shared/artifacts/constants.ts'
import {
  ArtifactActionStatusStateSchema,
  ArtifactValidationStateSchema
} from '../../../src/shared/artifacts/schemas.ts'
import { TRANSITION_STAGES } from '../../../src/shared/artifact-transitions/constants.ts'
import { ArtifactTransitionStageSchema } from '../../../src/shared/artifact-transitions/schemas.ts'
import { SERVER_EVENT_TYPES } from '../../../src/shared/events/types.ts'

function literals(schema: { anyOf: { const: string }[] }): string[] {
  return schema.anyOf.map(item => item.const)
}

test('the lists of states match the schemas of the API', () => {
  assert.deepEqual(
    [...ARTIFACT_ACTION_STATES].sort(),
    literals(ArtifactActionStatusStateSchema).sort()
  )
  assert.deepEqual(
    [...ARTIFACT_VALIDATION_STATES].sort(),
    literals(ArtifactValidationStateSchema).sort()
  )
  assert.deepEqual(
    [...TRANSITION_STAGES].sort(),
    literals(ArtifactTransitionStageSchema).sort()
  )
})

test('every state has one lifecycle event name and no name repeats', () => {
  const expected = [
    ...ARTIFACT_ACTION_STATES.map(state => `artifact-action:${state}`),
    ...TRANSITION_STAGES.map(stage => `artifact-transition:${stage}`),
    ...ARTIFACT_VALIDATION_STATES.map(state => `artifact-validation:${state}`)
  ]
  for (const name of expected) {
    assert.ok(
      SERVER_EVENT_TYPES.some(type => type === name),
      name
    )
  }
  assert.equal(new Set(SERVER_EVENT_TYPES).size, SERVER_EVENT_TYPES.length)
})
