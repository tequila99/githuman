import { uid } from 'quasar'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/api/client'
import type {
  CreateWikiInput,
  UpdateWikiInput,
  Wiki,
  WikiCheckOperation,
  WikiLintFindingsPage,
  WikiLintReport,
  WikiList,
  WikiPage,
  WikiGraph,
  WikiPages,
  WikiSearchResult,
  WikiSnapshot
} from '@/api/types'
import { WIKI_LIST_LIMIT_MAX } from '../../shared/wiki/constants.ts'

const wikiPath = (id: string) => '/api/wiki/' + encodeURIComponent(id)

export const wikiApi = {
  list: (signal?: AbortSignal) => apiGet<WikiList>('/api/wiki', signal),
  create: (input: CreateWikiInput) => apiPost<Wiki>('/api/wiki', input),
  update: (id: string, input: UpdateWikiInput) =>
    apiPatch<Wiki>(wikiPath(id), input),
  remove: (id: string, confirmName: string, expectedRevision: number) =>
    apiDelete<void>(
      wikiPath(id) +
        '?' +
        new URLSearchParams({
          confirmName,
          expectedRevision: String(expectedRevision)
        }).toString()
    ),
  /** Reads every page of the list; the server pages it by 100. */
  async pages(id: string, signal?: AbortSignal): Promise<WikiPages['pages']> {
    const all: WikiPages['pages'] = []
    let cursor: string | null = null
    do {
      const query = new URLSearchParams({ limit: String(WIKI_LIST_LIMIT_MAX) })
      if (cursor) query.set('cursor', cursor)
      const page: WikiPages = await apiGet<WikiPages>(
        `${wikiPath(id)}/pages?${query.toString()}`,
        signal
      )
      all.push(...page.pages)
      cursor = page.nextCursor
    } while (cursor)
    return all
  },
  graph: (id: string, signal?: AbortSignal) =>
    apiGet<WikiGraph>(`${wikiPath(id)}/graph`, signal),
  page: (id: string, slug: string, signal?: AbortSignal) =>
    apiGet<WikiPage>(
      `${wikiPath(id)}/pages/${encodeURIComponent(slug)}`,
      signal
    ),
  snapshot: (id: string, file: string, signal?: AbortSignal) =>
    apiGet<WikiSnapshot>(
      `${wikiPath(id)}/raw/${encodeURIComponent(file)}`,
      signal
    ),
  search: (q: string, wikiIds: string[] | null, signal?: AbortSignal) => {
    const query = new URLSearchParams({ q, limit: String(WIKI_LIST_LIMIT_MAX) })
    if (wikiIds) query.set('wikiIds', wikiIds.join(','))
    return apiGet<WikiSearchResult>(
      `/api/wiki/search?${query.toString()}`,
      signal
    )
  },
  /** Starts a structure check. The result arrives with the finished operation. */
  check: (id: string) =>
    apiPost<WikiCheckOperation>(`${wikiPath(id)}/check`, {
      requestId: uid()
    }),
  lintReport: (id: string) =>
    apiGet<WikiLintReport>(`${wikiPath(id)}/lint-report`),
  lintFindings: (
    id: string,
    phase: 'pre' | 'post',
    offset: number,
    limit: number
  ) =>
    apiGet<WikiLintFindingsPage>(
      `${wikiPath(id)}/lint-report/findings?phase=${phase}&offset=${offset}&limit=${limit}`
    ),
  checkStatus: (id: string, operationId: string) =>
    apiGet<WikiCheckOperation>(
      `${wikiPath(id)}/check/${encodeURIComponent(operationId)}`
    )
}
