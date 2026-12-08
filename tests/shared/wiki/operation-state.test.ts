import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isActiveIngest,
  isActiveLibrarian,
  isTerminalOperationState,
  needsDecision
} from '../../../src/shared/wiki/operation-state.ts'

test('only active ingest operations belong in the librarian menu', () => {
  for (const state of [
    'awaiting_choice',
    'awaiting_targets',
    'queued',
    'running'
  ]) {
    assert.equal(isActiveIngest({ kind: 'ingest', state }), true)
    assert.equal(isTerminalOperationState(state), false)
    for (const kind of ['query', 'save_answer', 'route', 'lint']) {
      assert.equal(isActiveIngest({ kind, state }), false)
    }
  }
  for (const state of ['completed', 'failed', 'cancelled', 'interrupted']) {
    assert.equal(isTerminalOperationState(state), true)
    assert.equal(isActiveIngest({ kind: 'ingest', state }), false)
  }
  assert.equal(needsDecision({ state: 'awaiting_choice' }), true)
  assert.equal(needsDecision({ state: 'awaiting_targets' }), true)
  assert.equal(needsDecision({ state: 'running' }), false)
})

test('every active operation kind shows a librarian in the menu', () => {
  for (const kind of ['ingest', 'lint', 'query', 'save_answer']) {
    for (const state of ['queued', 'running', 'awaiting_choice']) {
      assert.equal(isActiveLibrarian({ state }), true, `${kind} ${state}`)
    }
    assert.equal(isActiveIngest({ kind, state: 'running' }), kind === 'ingest')
  }
  assert.equal(isActiveLibrarian({ state: 'completed' }), false)
})
