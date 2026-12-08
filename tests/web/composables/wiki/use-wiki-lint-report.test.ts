import { test } from 'node:test'
import assert from 'node:assert/strict'
import { wikiApi } from '@/api/wiki'
import { ApiRequestError } from '@/api/client'
import { useWikiLintReport } from '@/composables/wiki/use-wiki-lint-report'
import type { WikiFinding, WikiLintReport } from '@/api/types'

const REPORT: WikiLintReport = {
  wikiId: 'w1',
  kind: 'semantic',
  operationId: 'op',
  createdAt: '2026-12-07T10:00:00.000Z',
  analysisStartedAt: '2026-12-07T09:59:00.000Z',
  committed: true,
  stale: false,
  preTotal: 3,
  postTotal: 2,
  edits: [],
  semanticStatus: 'incomplete',
  semanticText: null
}

function finding(slug: string): WikiFinding {
  return {
    code: 'orphan',
    severity: 'warning',
    slug,
    target: null,
    message: 'No ordinary page links to this page.'
  }
}

test('the report loads both phases and pages in more findings', async t => {
  const pages = [
    {
      phase: 'post' as const,
      total: 2,
      offset: 0,
      nextOffset: 1,
      findings: [finding('a')]
    },
    {
      phase: 'post' as const,
      total: 2,
      offset: 1,
      nextOffset: null,
      findings: [finding('b')]
    },
    {
      phase: 'pre' as const,
      total: 1,
      offset: 0,
      nextOffset: null,
      findings: [finding('c')]
    }
  ]
  t.mock.method(wikiApi, 'lintReport', async () => REPORT)
  const findings = t.mock.method(
    wikiApi,
    'lintFindings',
    async (_id: string, phase: 'pre' | 'post', offset: number) =>
      pages.find(item => item.phase === phase && item.offset === offset)!
  )
  const state = useWikiLintReport()
  await state.load('w1')
  assert.equal(state.report.value?.operationId, 'op')
  assert.deepEqual(
    state.findings.value.post.map(item => item.slug),
    ['a']
  )
  assert.deepEqual(
    state.findings.value.pre.map(item => item.slug),
    ['c']
  )
  assert.equal(state.next.value.post, 1)
  assert.equal(state.next.value.pre, null)
  await state.more('w1', 'post')
  assert.deepEqual(
    state.findings.value.post.map(item => item.slug),
    ['a', 'b']
  )
  assert.equal(state.next.value.post, null)
  // A phase without more findings asks for nothing.
  const calls = findings.mock.callCount()
  await state.more('w1', 'post')
  assert.equal(findings.mock.callCount(), calls)
})

function reportIdOf(state: ReturnType<typeof useWikiLintReport>) {
  return state.report.value?.operationId
}

test('a missing report is empty, not an error, and a newer load wins', async t => {
  const state = useWikiLintReport()
  t.mock.method(wikiApi, 'lintReport', async () => {
    throw new ApiRequestError('No lint report yet.', 404)
  })
  await state.load('w1')
  assert.equal(state.empty.value, true)
  assert.equal(state.error.value, null)
  assert.equal(state.report.value, null)

  t.mock.restoreAll()
  t.mock.method(wikiApi, 'lintReport', async () => {
    throw new ApiRequestError('Boom', 500)
  })
  await state.load('w1')
  assert.equal(state.empty.value, false)
  assert.equal(state.error.value, 'Boom')

  t.mock.restoreAll()
  let release!: () => void
  const slow = new Promise<void>(resolve => {
    release = resolve
  })
  let call = 0
  t.mock.method(wikiApi, 'lintReport', async () => {
    call++
    if (call === 1) await slow
    return { ...REPORT, operationId: `op-${call}` }
  })
  t.mock.method(wikiApi, 'lintFindings', async () => ({
    phase: 'post' as const,
    total: 0,
    offset: 0,
    nextOffset: null,
    findings: []
  }))
  const first = state.load('w1')
  await state.load('w1')
  release()
  await first
  assert.equal(reportIdOf(state), 'op-2')
})
