import { computed, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { wikiApi } from '@/api/wiki'
import { isTerminalOperationState } from '../../shared/wiki/operation-state.ts'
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

// Delay between polls of a running structure check.
const CHECK_POLL_MS = 250
// A check that needs more polls than this failed or the server is stuck.
const CHECK_POLL_ATTEMPTS = 240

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
  // Only the last search may write results: an older response can arrive later.
  let searchSeq = 0
  // The catalog dialogs open from the menu, the sidebar and the empty state.
  const createOpen = shallowRef(false)
  const editOpen = shallowRef(false)
  const deleteOpen = shallowRef(false)
  // The dialogs copy their fields when they open, so the target is set before it.
  const dialogWiki = shallowRef<Wiki | null>(null)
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
      searchSeq++
    }
    if (pageChanged) {
      page.value = null
      pageError.value = null
      pageMissing.value = false
    }
    await Promise.all([
      wikiChanged ? refreshPages() : undefined,
      pageChanged ? refreshPage() : undefined
    ])
  }

  /**
   * Answer to a batch of SSE wiki:changed events. A null id stands for an event
   * without a wikiId: the catalog changed. Each list is read once per batch.
   */
  async function changed(ids: readonly (string | null)[]) {
    await refresh()
    if (ids.some(id => id === null || id === wikiId.value)) {
      await Promise.all([refreshPages(), refreshPage()])
      if (results.value) await search()
    }
  }

  async function search() {
    const seq = ++searchSeq
    const text = query.value.trim()
    if (!text) {
      results.value = null
      searchError.value = null
      return
    }
    try {
      const ids =
        searchScope.value === 'wiki' && wikiId.value ? [wikiId.value] : null
      const items = (await wikiApi.search(text, ids)).items
      if (seq !== searchSeq) return
      results.value = items
      searchError.value = null
    } catch (err) {
      if (seq === searchSeq) searchError.value = errorMessage(err)
    }
  }

  function openEdit(wiki: Wiki) {
    dialogWiki.value = wiki
    editOpen.value = true
  }
  function openDelete(wiki: Wiki) {
    dialogWiki.value = wiki
    deleteOpen.value = true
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
    let operation = await wikiApi.check(id)
    // A check ends in seconds, so a short poll is simpler than an SSE wait.
    for (
      let attempt = 0;
      !isTerminalOperationState(operation.state) &&
      attempt < CHECK_POLL_ATTEMPTS;
      attempt++
    ) {
      await new Promise(resolve => setTimeout(resolve, CHECK_POLL_MS))
      operation = await wikiApi.checkStatus(id, operation.id)
    }
    if (operation.state !== 'completed' || !operation.check) {
      throw new Error(operation.error ?? 'The structure check did not finish.')
    }
    if (id === wikiId.value) await Promise.all([refreshPages(), refreshPage()])
    return operation.check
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
    createOpen,
    editOpen,
    deleteOpen,
    dialogWiki,
    openEdit,
    openDelete,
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
