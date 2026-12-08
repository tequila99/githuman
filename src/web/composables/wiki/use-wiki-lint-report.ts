import { shallowRef } from 'vue'
import { wikiApi } from '@/api/wiki'
import { ApiRequestError } from '@/api/client'
import { errorMessage } from '@/utils/error-message'
import type { WikiFinding, WikiLintReport } from '@/api/types'

// Findings per request. The server allows up to 100.
const FINDINGS_PAGE = 50

type Phase = 'pre' | 'post'

/** The last lint report of one wiki and its findings, loaded page by page. */
export function useWikiLintReport() {
  const report = shallowRef<WikiLintReport | null>(null)
  const empty = shallowRef(false)
  const error = shallowRef<string | null>(null)
  const loading = shallowRef(false)
  const findings = shallowRef<Record<Phase, WikiFinding[]>>({
    pre: [],
    post: []
  })
  // Offset of the next page, or null when the phase has no more.
  const next = shallowRef<Record<Phase, number | null>>({
    pre: null,
    post: null
  })
  // A newer load makes every older answer stale.
  let version = 0

  async function page(
    wikiId: string,
    phase: Phase,
    offset: number,
    seq: number
  ) {
    const result = await wikiApi.lintFindings(
      wikiId,
      phase,
      offset,
      FINDINGS_PAGE
    )
    if (seq !== version) return
    findings.value = {
      ...findings.value,
      [phase]: offset
        ? [...findings.value[phase], ...result.findings]
        : result.findings
    }
    next.value = { ...next.value, [phase]: result.nextOffset }
  }

  async function load(wikiId: string) {
    const seq = ++version
    loading.value = true
    error.value = null
    empty.value = false
    findings.value = { pre: [], post: [] }
    next.value = { pre: null, post: null }
    try {
      const loaded = await wikiApi.lintReport(wikiId)
      if (seq !== version) return
      report.value = loaded
      await Promise.all([
        page(wikiId, 'post', 0, seq),
        page(wikiId, 'pre', 0, seq)
      ])
    } catch (cause) {
      if (seq !== version) return
      report.value = null
      if (cause instanceof ApiRequestError && cause.status === 404) {
        empty.value = true
      } else {
        error.value = errorMessage(cause)
      }
    } finally {
      if (seq === version) loading.value = false
    }
  }

  async function more(wikiId: string, phase: Phase) {
    const offset = next.value[phase]
    if (offset === null) return
    try {
      await page(wikiId, phase, offset, version)
    } catch (cause) {
      error.value = errorMessage(cause)
    }
  }

  return { report, empty, error, loading, findings, next, load, more }
}
