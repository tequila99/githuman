// oxlint-disable-next-line import/no-unassigned-import -- randomUUID must be removed before quasar loads
import '../fixtures/insecure-context.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { wikiApi } from '@/api/wiki'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { operation, selectOperation } from '../fixtures/wiki-operation.ts'
import { mountWikiIngest } from '../fixtures/mount-wiki-ingest.ts'

interface SentBody {
  requestId?: string
  newWiki?: { requestId?: string }
}

test('every wiki command sends a requestId without crypto.randomUUID', async t => {
  assert.equal(typeof crypto.randomUUID, 'undefined')
  const sent: { url: string; body: SentBody }[] = []
  t.mock.method(
    globalThis,
    'fetch',
    async (url: unknown, init?: RequestInit) => {
      assert.ok(typeof url === 'string')
      if (init?.method === 'POST') {
        assert.ok(typeof init.body === 'string')
        sent.push({ url, body: JSON.parse(init.body) as SentBody })
      }
      const kind = url === '/api/wiki/queries' ? 'query' : 'ingest'
      return Response.json(operation(kind, { kind }))
    }
  )

  setActivePinia(createPinia())
  const store = useWikiOperationsStore()
  await wikiApi.check('w1')
  await store.ask('Question', ['w1'])
  await store.saveAnswer(['w1'])
  await store.startLint('w1')
  await store.saveAnswerFor('query', ['w1'])

  const ingest = mountWikiIngest(t)
  ingest.store.open({ storageId: 's', noteId: 'n', path: 'Note.md' })
  await nextTick()
  ingest.form.targets.value = ['w1']
  await ingest.form.start()
  selectOperation(
    ingest.store,
    operation('targets', { state: 'awaiting_targets' })
  )
  ingest.form.newWiki.value = true
  ingest.form.newWikiName.value = 'New wiki'
  await ingest.form.confirmTargets()

  assert.deepEqual(
    sent.map(request => request.url),
    [
      '/api/wiki/w1/check',
      '/api/wiki/queries',
      '/api/wiki/operations/query/save',
      '/api/wiki/lint',
      '/api/wiki/operations/query/save',
      '/api/wiki/operations',
      '/api/wiki/operations/targets/targets'
    ]
  )
  const ids = sent.map(
    request => request.body.newWiki?.requestId ?? request.body.requestId
  )
  assert.ok(ids.every(Boolean))
  assert.equal(new Set(ids).size, ids.length)
})
