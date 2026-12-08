import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import { WikiChecksService } from '../../../src/server/services/wiki/wiki-checks.service.ts'
import {
  WikiLintRepository,
  type WikiCheckRow
} from '../../../src/server/repositories/wiki-lint.repo.ts'
import type { WikiService } from '../../../src/server/services/wiki/wiki.service.ts'

const NOW = new Date('2026-12-07T12:00:00.000Z')

test('recover interrupts unfinished checks and keeps finished ones', () => {
  const db = createTestDatabase()
  const repo = new WikiLintRepository(db)
  const row = (id: string, state: WikiCheckRow['state']): WikiCheckRow => ({
    id,
    wikiId: 'w1',
    requestId: `req-${id}`,
    requestDigest: 'digest',
    state,
    result: null,
    error: null,
    createdAt: NOW.toISOString(),
    startedAt: null,
    finishedAt: null
  })
  repo.insertCheck(row('lost', 'running'))
  repo.insertCheck(row('done', 'completed'))
  const service = new WikiChecksService({
    db,
    wiki: {} as WikiService,
    now: () => NOW
  })
  service.recover()
  const lost = service.get('w1', 'lost')
  assert.equal(lost.state, 'interrupted')
  assert.equal(lost.error, 'The server restarted during the check.')
  assert.equal(lost.finishedAt, NOW.toISOString())
  assert.equal(service.get('w1', 'done').state, 'completed')
})
