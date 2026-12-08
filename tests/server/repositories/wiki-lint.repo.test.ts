import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import {
  WikiLintRepository,
  type WikiLintReportRow
} from '../../../src/server/repositories/wiki-lint.repo.ts'

function report(
  operationId: string,
  analysisStartedAt: string
): WikiLintReportRow {
  return {
    wikiId: 'w1',
    kind: 'semantic',
    operationId,
    analysisStartedAt,
    createdAt: analysisStartedAt,
    evaluatedManifest: 'm',
    committedManifest: null,
    preFindings: [],
    postFindings: [],
    edits: [],
    semanticStatus: 'none',
    semanticText: null
  }
}

test('an older analysis never replaces a newer report', () => {
  const repo = new WikiLintRepository(createTestDatabase())
  assert.equal(
    repo.putReport(report('first', '2026-12-07T10:00:00.000Z')),
    true
  )
  assert.equal(
    repo.putReport(report('newer', '2026-12-07T11:00:00.000Z')),
    true
  )
  // A slow check that started earlier ends later and loses.
  assert.equal(
    repo.putReport(report('older', '2026-12-07T10:30:00.000Z')),
    false
  )
  assert.equal(repo.report('w1')?.operationId, 'newer')
  // The same analysis may update its own report.
  assert.equal(
    repo.putReport(report('newer', '2026-12-07T11:00:00.000Z')),
    true
  )
})
