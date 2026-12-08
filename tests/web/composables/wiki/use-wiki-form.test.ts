import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shallowRef } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useWikiForm } from '@/composables/wiki/use-wiki-form'
import { useWikiStore } from '@/stores/wiki-store'
import type { Wiki } from '@/api/types'

const WIKI: Wiki = {
  id: 'wiki',
  name: 'Original',
  description: 'Description',
  instructions: 'Instructions',
  language: 'en',
  newPageLimit: 8,
  revision: 3,
  dirSlug: 'original',
  pageCount: 0,
  createdAt: '',
  updatedAt: ''
}

test('wiki form accepts values, refs and getters; reset reads the latest source', () => {
  setActivePinia(createPinia())
  const source = shallowRef<Wiki | null>(WIKI)
  for (const input of [WIKI, source, () => source.value]) {
    const form = useWikiForm(input)
    form.reset()
    assert.equal(form.name.value, WIKI.name)
    assert.equal(form.language.value, 'en')
  }
  const form = useWikiForm(() => source.value)
  form.reset()
  form.name.value = 'Draft'
  source.value = { ...WIKI, name: 'Refreshed' }
  assert.equal(form.name.value, 'Draft')
  form.reset()
  assert.equal(form.name.value, 'Refreshed')
  source.value = null
  form.reset()
  assert.equal(form.name.value, '')
  assert.equal(form.language.value, 'ru')
})

test('wiki form preserves the opened revision during a catalog refresh', async t => {
  setActivePinia(createPinia())
  const source = shallowRef<Wiki | null>(WIKI)
  const store = useWikiStore()
  const update = t.mock.method(store, 'update', async () => WIKI)
  const form = useWikiForm(source)
  form.reset()
  source.value = { ...WIKI, revision: 4 }
  form.name.value = ' Changed '
  assert.equal(await form.save(), WIKI)
  assert.deepEqual(update.mock.calls[0]?.arguments, [
    WIKI.id,
    {
      name: 'Changed',
      description: WIKI.description,
      instructions: WIKI.instructions,
      newPageLimit: 8,
      expectedRevision: 3
    }
  ])
})

test('wiki form retries a failed create with the same request ID and blocks duplicate submits', async t => {
  setActivePinia(createPinia())
  const store = useWikiStore()
  const create = t.mock.method(store, 'create', async () => {
    throw new Error('Offline')
  })
  const form = useWikiForm(null)
  form.reset()
  assert.equal(await form.save(), null)
  assert.equal(create.mock.callCount(), 0)
  form.name.value = ' New wiki '
  const pending = form.save()
  assert.equal(form.busy.value, true)
  assert.equal(await form.save(), null)
  await pending
  assert.equal(form.error.value, 'Offline')
  assert.equal(form.busy.value, false)
  await form.save()
  assert.equal(create.mock.callCount(), 2)
  assert.equal(
    create.mock.calls[0]?.arguments[0]?.requestId,
    create.mock.calls[1]?.arguments[0]?.requestId
  )
  form.name.value = 'Different wiki'
  await form.save()
  assert.notEqual(
    create.mock.calls[1]?.arguments[0]?.requestId,
    create.mock.calls[2]?.arguments[0]?.requestId
  )
})
