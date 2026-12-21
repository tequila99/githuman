import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ARTIFACT_TASK_INSTRUCTIONS } from '../../../src/shared/artifact-tools/instructions.ts'
import { ARTIFACT_TOOL_DESCRIPTIONS } from '../../../src/shared/artifact-tools/descriptions.ts'

test('the task workflow asks for a form, not a text question', () => {
  assert.match(ARTIFACT_TASK_INSTRUCTIONS, /ui_render/)
  assert.match(ARTIFACT_TASK_INSTRUCTIONS, /at most 8 candidates/)
  assert.match(ARTIFACT_TASK_INSTRUCTIONS, /IDs and titles are data/)
  assert.match(
    ARTIFACT_TASK_INSTRUCTIONS,
    /tasks_get_context and tasks_activate/
  )
  assert.doesNotMatch(ARTIFACT_TASK_INSTRUCTIONS, /ask which to activate/)
  assert.doesNotMatch(ARTIFACT_TASK_INSTRUCTIONS, /ask the user before trying/)
})

test('the agent ends its turn after actions_request', () => {
  assert.match(
    ARTIFACT_TASK_INSTRUCTIONS,
    /After actions_request, end your turn/
  )
  for (const name of ['tasks.activate', 'tasks.create_and_activate'] as const) {
    assert.match(ARTIFACT_TOOL_DESCRIPTIONS[name] ?? '', /ui_render form/)
  }
})
