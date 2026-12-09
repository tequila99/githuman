import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { WikiOperation } from '@/api/types'
import { wikiOperationCaption } from '@/utils/wiki-operation-caption'

// A stub that prints the key and the name, so the test reads the chosen step.
const t = (key: string, named?: Record<string, unknown>) =>
  `${key}|${typeof named?.name === 'string' ? named.name : ''}`

function operation(patch: Record<string, unknown>) {
  return {
    kind: 'ingest',
    phase: 'working',
    state: 'running',
    note: null,
    question: null,
    targets: [],
    ...patch
  } as unknown as WikiOperation
}

test('subject is the note path, then the question, then the first wiki', () => {
  const note = { path: 'a.md' }
  const target = { wikiName: 'Wiki one' }
  const all = { note, question: 'why?', targets: [target] }
  assert.equal(wikiOperationCaption(t, operation(all)).subject, 'a.md')
  assert.equal(
    wikiOperationCaption(t, operation({ ...all, note: null })).subject,
    'why?'
  )
  assert.equal(
    wikiOperationCaption(t, operation({ ...all, note: null, question: null }))
      .subject,
    'Wiki one'
  )
  assert.equal(wikiOperationCaption(t, operation({})).subject, '')
})

test('the routing step applies to an ingest only', () => {
  const routing = { phase: 'routing', note: { path: 'a.md' } }
  assert.equal(
    wikiOperationCaption(t, operation(routing)).activity,
    'wiki.activity.routing|a.md'
  )
  assert.equal(
    wikiOperationCaption(t, operation({ ...routing, kind: 'query' })).activity,
    'wiki.activity.query|a.md'
  )
})

test('the caption adds the decision suffix when a decision is needed', () => {
  const plain = wikiOperationCaption(t, operation({ state: 'running' }))
  assert.equal(plain.waiting, false)
  assert.equal(plain.caption, plain.activity)
  const waiting = wikiOperationCaption(
    t,
    operation({ state: 'awaiting_targets' })
  )
  assert.equal(waiting.waiting, true)
  assert.equal(
    waiting.caption,
    `${waiting.activity} · wiki.ingest.needsDecision|`
  )
})
