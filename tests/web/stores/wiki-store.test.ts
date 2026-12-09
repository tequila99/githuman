import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { wikiApi } from '@/api/wiki'
import { ApiRequestError } from '@/api/client'
import { useWikiStore } from '@/stores/wiki-store'
import type { Wiki, WikiPage, WikiPageSummary } from '@/api/types'

const WIKI: Wiki = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'W',
  description: '',
  language: 'en',
  instructions: '',
  newPageLimit: 8,
  dirSlug: 'w',
  revision: 1,
  pageCount: 1,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z'
}
const SUMMARY: WikiPageSummary = {
  slug: 'alpha',
  title: 'Alpha',
  type: 'concept',
  system: false,
  valid: true,
  tags: [],
  updated: null
}

function page(slug: string): WikiPage {
  return {
    wikiId: WIKI.id,
    slug,
    title: slug,
    type: null,
    system: false,
    valid: true,
    errors: [],
    tags: [],
    created: null,
    updated: null,
    sources: [],
    body: '',
    hash: 'h',
    revision: 1,
    links: [],
    backlinks: []
  }
}

test('open loads pages once per wiki and the page per slug; 404 marks a missing page', async t => {
  setActivePinia(createPinia())
  const calls: string[] = []
  t.mock.method(wikiApi, 'list', async () => ({ wikis: [WIKI], root: '/r' }))
  t.mock.method(wikiApi, 'pages', async (id: string) => {
    calls.push('pages:' + id)
    return [SUMMARY, { ...SUMMARY, slug: 'bad', valid: false }]
  })
  t.mock.method(wikiApi, 'page', async (_id: string, slug: string) => {
    calls.push('page:' + slug)
    if (slug === 'missing') throw new ApiRequestError('Page not found.', 404)
    return page(slug)
  })
  const store = useWikiStore()
  await store.refresh()
  await store.open(WIKI.id, 'index')
  await store.open(WIKI.id, 'alpha')
  assert.deepEqual(calls, ['pages:' + WIKI.id, 'page:index', 'page:alpha'])
  assert.equal(store.current?.id, WIKI.id)
  assert.deepEqual([...store.validSlugs], ['alpha'])
  await store.open(WIKI.id, 'missing')
  assert.equal(store.page, null)
  assert.equal(store.pageMissing, true)
  assert.equal(store.pageError, null)
  const requestCount = calls.length
  await store.open(WIKI.id, null)
  assert.equal(store.slug, null)
  assert.equal(store.page, null)
  assert.equal(store.pageMissing, false)
  assert.equal(store.pageError, null)
  assert.deepEqual(
    store.pages.map(item => item.slug),
    ['alpha', 'bad']
  )
  assert.equal(calls.length, requestCount)
})

test('wiki:changed for another wiki refreshes only the catalog; search uses the scope', async t => {
  setActivePinia(createPinia())
  let pagesCalls = 0
  const searches: (string[] | null)[] = []
  t.mock.method(wikiApi, 'list', async () => ({ wikis: [WIKI], root: '/r' }))
  t.mock.method(wikiApi, 'pages', async () => {
    pagesCalls++
    return [SUMMARY]
  })
  t.mock.method(wikiApi, 'page', async (_id: string, slug: string) =>
    page(slug)
  )
  t.mock.method(wikiApi, 'search', async (_q: string, ids: string[] | null) => {
    searches.push(ids)
    return { items: [], nextCursor: null }
  })
  const store = useWikiStore()
  await store.open(WIKI.id, 'index')
  await store.changed(['22222222-2222-4222-8222-222222222222'])
  assert.equal(pagesCalls, 1)
  await store.changed([WIKI.id])
  assert.equal(pagesCalls, 2)
  store.query = 'x'
  await store.search()
  store.searchScope = 'all'
  await store.search()
  assert.deepEqual(searches, [[WIKI.id], null])
  store.query = ' '
  await store.search()
  assert.equal(store.results, null)
})

test('a late search response does not bring back results after the query is cleared', async t => {
  setActivePinia(createPinia())
  let resolve!: () => void
  t.mock.method(wikiApi, 'list', async () => ({ wikis: [WIKI], root: '/r' }))
  t.mock.method(wikiApi, 'pages', async () => [SUMMARY])
  t.mock.method(wikiApi, 'page', async (_id: string, slug: string) =>
    page(slug)
  )
  t.mock.method(wikiApi, 'search', async () => {
    await new Promise<void>(done => (resolve = done))
    return { items: [], nextCursor: null }
  })
  const store = useWikiStore()
  await store.open(WIKI.id, 'index')
  store.query = 'x'
  const pending = store.search()
  store.query = ''
  await store.search()
  resolve()
  await pending
  assert.equal(store.results, null)
})

test('a batch of wiki:changed events reads the catalog and the open wiki once (ADR 0158)', async t => {
  setActivePinia(createPinia())
  const list = t.mock.method(wikiApi, 'list', async () => ({
    wikis: [WIKI],
    root: '/r'
  }))
  const pages = t.mock.method(wikiApi, 'pages', async () => [SUMMARY])
  const pageRead = t.mock.method(
    wikiApi,
    'page',
    async (_id: string, slug: string) => page(slug)
  )
  const store = useWikiStore()
  await store.open(WIKI.id, 'index')
  list.mock.resetCalls()
  pages.mock.resetCalls()
  pageRead.mock.resetCalls()
  await store.changed([null, WIKI.id, '22222222-2222-4222-8222-222222222222'])
  assert.equal(list.mock.callCount(), 1)
  assert.equal(pages.mock.callCount(), 1)
  assert.equal(pageRead.mock.callCount(), 1)
})
