import assert from 'node:assert/strict'
import type { buildApp } from '../../../src/server/app.ts'
import { isTerminalOperationState } from '../../../src/shared/wiki/operation-state.ts'
import type {
  WikiCheck,
  WikiCheckOperation
} from '../../../src/shared/wiki/types.ts'

// Poll limit. A check of a test wiki ends within a few polls.
const MAX_POLLS = 200

/** Starts a structure check and waits until its operation ends. */
export async function runCheckOperation(
  app: ReturnType<typeof buildApp>,
  wikiId: string
): Promise<WikiCheckOperation> {
  const started = await app.inject({
    method: 'POST',
    url: `/api/wiki/${wikiId}/check`,
    payload: { requestId: crypto.randomUUID() }
  })
  assert.equal(started.statusCode, 202, started.body)
  let operation = started.json<WikiCheckOperation>()
  for (let poll = 0; !isTerminalOperationState(operation.state); poll++) {
    assert.ok(poll < MAX_POLLS, 'The check did not end.')
    await new Promise(resolve => setTimeout(resolve, 10))
    const response = await app.inject(
      `/api/wiki/${wikiId}/check/${operation.id}`
    )
    operation = response.json<WikiCheckOperation>()
  }
  return operation
}

/** Runs a check that must succeed and returns its result. */
export async function runCheck(
  app: ReturnType<typeof buildApp>,
  wikiId: string
): Promise<WikiCheck> {
  const operation = await runCheckOperation(app, wikiId)
  assert.equal(operation.state, 'completed', operation.error ?? '')
  assert.ok(operation.check)
  return operation.check
}
