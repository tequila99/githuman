import type { WikiLinkTarget } from '@/utils/markdown'

export interface CitationTarget {
  wikiId: string
  slug: string
}

/**
 * Finds the one cited page that a wikilink names. `wikiId/slug` is exact.
 * A bare slug must match one wiki: the same page cited at two versions is one
 * target, the same slug in two wikis is ambiguous. The server applies the same rule.
 */
export function findCitation<T extends CitationTarget>(
  citations: readonly T[],
  target: string
): T | null {
  const split = target.indexOf('/')
  const wikiId = split < 0 ? null : target.slice(0, split)
  const slug = split < 0 ? target : target.slice(split + 1)
  const matches = citations.filter(
    citation =>
      citation.slug === slug && (wikiId === null || citation.wikiId === wikiId)
  )
  const wikis = new Set(matches.map(citation => citation.wikiId))
  return wikis.size === 1 ? (matches[0] ?? null) : null
}

/** Builds the link of a wikilink in an answer. A target without a citation stays unresolved. */
export function citationLink(
  citations: readonly CitationTarget[],
  target: string,
  heading: string | null,
  href: (citation: CitationTarget, hash: string) => string
): WikiLinkTarget {
  const citation = findCitation(citations, target)
  if (!citation) return { href: '#', resolved: false }
  return {
    href: href(citation, heading ? '#' + encodeURIComponent(heading) : ''),
    resolved: true
  }
}
