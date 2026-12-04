import { computed, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { wikiApi } from '@/api/wiki'
import { ApiRequestError } from '@/api/client'
import type {
  CreateWikiInput,
  UpdateWikiInput,
  Wiki,
  WikiCheck,
  WikiPage,
  WikiPageSummary,
  WikiSearchItem
} from '@/api/types'
import { singleFlight } from '@/utils/single-flight'
import { errorMessage } from '@/utils/error-message'

/**
 * Read-only state of the Wiki section (ADR 0150): catalog, pages of one wiki,
 * the open page and search. SSE wiki:changed refreshes the parts it names.
 */
export const useWikiStore = defineStore('wiki', () => {
  const wikis = shallowRef<Wiki[]>([])
  const root = shallowRef('')
  const listError = shallowRef<string | null>(null)
  const loaded = shallowRef(false)
  const wikiId = shallowRef<string | null>(null)
  const pages = shallowRef<WikiPageSummary[]>([])
  const pagesError = shallowRef<string | null>(null)
  const slug = shallowRef<string | null>(null)
  const page = shallowRef<WikiPage | null>(null)
  const pageError = shallowRef<string | null>(null)
  const pageMissing = shallowRef(false)
  const pageLoading = shallowRef(false)
  const query = shallowRef('')
  const searchScope = shallowRef<'wiki' | 'all'>('wiki')
  const results = shallowRef<WikiSearchItem[] | null>(null)
  const searchError = shallowRef<string | null>(null)
  const current = computed(
    () => wikis.value.find(item => item.id === wikiId.value) ?? null
  )
  // Valid page slugs of the open wiki. Wikilinks to other slugs are broken.
  const validSlugs = computed(
    () => new Set(pages.value.filter(item => item.valid).map(item => item.slug))
  )

  const refresh = singleFlight(async () => {
    try {
      const list = await wikiApi.list()
      wikis.value = list.wikis
      root.value = list.root
      listError.value = null
    } catch (err) {
      listError.value = errorMessage(err)
    } finally {
      loaded.value = true
    }
  })

  const refreshPages = singleFlight(async () => {
    const id = wikiId.value
    if (!id) {
      pages.value = []
      return
    }
    try {
      const next = await wikiApi.pages(id)
      if (id !== wikiId.value) return
      pages.value = next
      pagesError.value = null
    } catch (err) {
      if (id === wikiId.value) pagesError.value = errorMessage(err)
    }
  })

  const refreshPage = singleFlight(async () => {
    const id = wikiId.value
    const name = slug.value
    if (!id || !name) {
      page.value = null
      pageMissing.value = false
      return
    }
    pageLoading.value = true
    try {
      const next = await wikiApi.page(id, name)
      if (id !== wikiId.value || name !== slug.value) return
      page.value = next
      pageError.value = null
      pageMissing.value = false
    } catch (err) {
      if (id !== wikiId.value || name !== slug.value) return
      page.value = null
      pageMissing.value = err instanceof ApiRequestError && err.status === 404
      pageError.value = pageMissing.value ? null : errorMessage(err)
    } finally {
      pageLoading.value = false
    }
  })

  /** Selects a wiki and a page; it loads only what changed. */
  async function open(nextWiki: string | null, nextSlug: string | null) {
    const wikiChanged = nextWiki !== wikiId.value
    const pageChanged = wikiChanged || nextSlug !== slug.value
    wikiId.value = nextWiki
    slug.value = nextSlug
    if (wikiChanged) {
      pages.value = []
      pagesError.value = null
      results.value = null
    }
    if (pageChanged) page.value = null
    await Promise.all([
      wikiChanged ? refreshPages() : undefined,
      pageChanged ? refreshPage() : undefined
    ])
  }

  /** Answer to SSE wiki:changed. Without a wikiId the catalog changed. */
  async function changed(id?: string) {
    await refresh()
    if (!id || id === wikiId.value) {
      await Promise.all([refreshPages(), refreshPage()])
      if (results.value) await search()
    }
  }

  async function search() {
    const text = query.value.trim()
    if (!text) {
      results.value = null
      searchError.value = null
      return
    }
    try {
      const ids =
        searchScope.value === 'wiki' && wikiId.value ? [wikiId.value] : null
      results.value = (await wikiApi.search(text, ids)).items
      searchError.value = null
    } catch (err) {
      searchError.value = errorMessage(err)
    }
  }

  async function create(input: CreateWikiInput): Promise<Wiki> {
    const wiki = await wikiApi.create(input)
    await refresh()
    return wiki
  }
  async function update(id: string, input: UpdateWikiInput): Promise<Wiki> {
    const wiki = await wikiApi.update(id, input)
    await refresh()
    return wiki
  }
  async function remove(wiki: Wiki, confirmName: string) {
    await wikiApi.remove(wiki.id, confirmName, wiki.revision)
    await refresh()
  }
  async function check(id: string): Promise<WikiCheck> {
    const result = await wikiApi.check(id)
    if (id === wikiId.value) await Promise.all([refreshPages(), refreshPage()])
    return result
  }

  return {
    wikis,
    root,
    listError,
    loaded,
    wikiId,
    current,
    pages,
    pagesError,
    validSlugs,
    slug,
    page,
    pageError,
    pageMissing,
    pageLoading,
    query,
    searchScope,
    results,
    searchError,
    refresh,
    open,
    changed,
    search,
    create,
    update,
    remove,
    check
  }
})
