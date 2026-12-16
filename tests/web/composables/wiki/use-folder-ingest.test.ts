import assert from 'node:assert/strict'
import { test } from 'node:test'
import { effectScope } from 'vue'
import { ApiRequestError } from '@/api/client'
import type { StartWikiIngestInput, WikiIngestScan } from '@/api/types'
import { useFolderIngest } from '@/composables/wiki/use-folder-ingest'

test('one scan survives dialog disposal and submits the fixed choice once per candidate', async () => {
  const scanned = Promise.withResolvers<WikiIngestScan>()
  const scope = effectScope()
  const attempts: StartWikiIngestInput[] = []
  const notices: unknown[] = []
  const controller = scope.run(() =>
    useFolderIngest({
      scan: () => scanned.promise,
      scanned(result) {
        notices.push([result.candidates.length, result.total])
        scope.stop()
      },
      finished: counts => notices.push(counts),
      async start(input) {
        attempts.push(input)
        if (input.note.noteId === 'rejected') {
          throw new ApiRequestError('Conflict', 409)
        }
        if (input.note.noteId === 'uncertain') {
          throw new TypeError('Network failure')
        }
        if (
          input.note.noteId === 'retried' &&
          attempts.filter(a => a === input).length === 1
        ) {
          throw new TypeError('Network failure')
        }
      }
    })
  )!
  const input = { storageId: 's', wikiId: 'one', folder: 'a' }
  const choice = { templateId: 't', templateRevision: 1 }
  const done = controller.submit(input, choice)
  await controller.submit(input, choice)
  choice.templateRevision = 2
  input.wikiId = 'two'
  scanned.resolve({
    total: 5,
    ingested: 1,
    candidates: ['rejected', 'uncertain', 'retried', 'last'].map(noteId => ({
      noteId,
      path: noteId
    }))
  })
  const expected = { created: 2, rejected: 1, uncertain: 1 }
  await done
  assert.deepEqual(notices, [[4, 5], expected])
  assert.deepEqual(
    attempts.map(a => a.note.noteId),
    ['rejected', 'uncertain', 'uncertain', 'retried', 'retried', 'last']
  )
  assert.deepEqual(attempts[1], attempts[2])
  assert.deepEqual(attempts[3], attempts[4])
  assert.equal(new Set(attempts.map(a => a.requestId)).size, 4)
  for (const attempt of attempts) {
    assert.deepEqual(attempt.wikiIds, ['one'])
    assert.deepEqual(attempt.launch, { templateId: 't', templateRevision: 1 })
    assert.equal(attempt.deduplication, 'note')
  }
})

test('empty scans distinguish empty and published folders and a scan failure allows retry', async () => {
  let total = -1
  const notices: number[] = []
  const controller = useFolderIngest({
    async scan() {
      if (total < 0) throw new Error('Folder unavailable')
      return { total, ingested: total, candidates: [] }
    },
    scanned(result) {
      notices.push(result.total)
    },
    start: () => assert.fail('Unexpected start'),
    finished: () => assert.fail('Unexpected queue result')
  })
  const submit = () =>
    controller.submit(
      { wikiId: 'wiki', storageId: 's', folder: '' },
      { presetId: 'p' }
    )
  await submit()
  assert.equal(controller.error.value, 'Folder unavailable')
  for (total of [0, 3]) await submit()
  assert.equal(controller.error.value, null)
  assert.deepEqual(notices, [0, 3])
})
