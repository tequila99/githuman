import { parseWikiLinks } from './links.ts'
import { wikiMarkdownLines } from './markdown-lines.ts'

// A See Also section holds links only. The heading text is part of the wiki format.
const SEE_ALSO_HEADING = '## See Also'
// Any ATX heading ends the section above it.
const HEADING_PATTERN = /^ {0,3}#{1,6}(?: |$)/
// One edit adds at most this many links, so a package stays reviewable.
export const WIKI_SEE_ALSO_MAX_TARGETS = 20

/** The only edits a lint librarian may make (ADR 0153). */
export type WikiStructuralEdit =
  | {
      kind: 'replace_link'
      /** UTF-16 offsets of the [[...]] token in the page body. */
      start: number
      end: number
      /** Exact text of the old token. It guards against a stale range. */
      expected: string
      /** New token. Only its target may differ from the old token. */
      replacement: string
    }
  | { kind: 'add_see_also'; targets: string[] }

export class WikiStructuralEditError extends Error {}

/**
 * Applies one structural edit to a page body. It never rewrites prose: the
 * original text stays as it is, outside one link token or one appended list.
 * `existing` holds the slugs of valid ordinary pages of the same wiki.
 */
export function applyStructuralEdit(
  body: string,
  edit: WikiStructuralEdit,
  slug: string,
  existing: ReadonlySet<string>
): string {
  return edit.kind === 'replace_link'
    ? replaceLink(body, edit, existing)
    : addSeeAlso(body, edit.targets, slug, existing)
}

function replaceLink(
  body: string,
  edit: Extract<WikiStructuralEdit, { kind: 'replace_link' }>,
  existing: ReadonlySet<string>
): string {
  const link = parseWikiLinks(body).find(
    item => item.start === edit.start && item.end === edit.end
  )
  if (!link || body.slice(edit.start, edit.end) !== edit.expected) {
    throw new WikiStructuralEditError(
      'The range is not the expected link. Read the page again.'
    )
  }
  if (existing.has(link.target)) {
    throw new WikiStructuralEditError('The link is not broken.')
  }
  const next = parseWikiLinks(edit.replacement)
  const [token] = next
  if (
    next.length !== 1 ||
    !token ||
    token.start !== 0 ||
    token.end !== edit.replacement.length
  ) {
    throw new WikiStructuralEditError(
      'The replacement must be exactly one wiki link.'
    )
  }
  if (!existing.has(token.target)) {
    throw new WikiStructuralEditError(
      `The page ${token.target} does not exist in this wiki.`
    )
  }
  if (token.label !== link.label || token.heading !== link.heading) {
    throw new WikiStructuralEditError(
      'Only the target of the link may change. Keep its label and heading.'
    )
  }
  return body.slice(0, edit.start) + edit.replacement + body.slice(edit.end)
}

function addSeeAlso(
  body: string,
  targets: string[],
  slug: string,
  existing: ReadonlySet<string>
): string {
  const unique = [...new Set(targets)]
  if (!unique.length || unique.length > WIKI_SEE_ALSO_MAX_TARGETS) {
    throw new WikiStructuralEditError(
      `Give 1 to ${WIKI_SEE_ALSO_MAX_TARGETS} different targets.`
    )
  }
  const linked = new Set(parseWikiLinks(body).map(link => link.target))
  for (const target of unique) {
    if (target === slug) {
      throw new WikiStructuralEditError('A page cannot link to itself.')
    }
    if (!existing.has(target)) {
      throw new WikiStructuralEditError(
        `The page ${target} does not exist in this wiki.`
      )
    }
    if (linked.has(target)) {
      throw new WikiStructuralEditError(`The page already links to ${target}.`)
    }
  }
  const items = unique.map(target => `- [[${target}]]`)
  const entries = [...wikiMarkdownLines(body)]
  const lines = entries.map(line => line.text)
  const heading = entries.findIndex(
    line => !line.code && line.text.trimEnd() === SEE_ALSO_HEADING
  )
  if (heading === -1) {
    const base = body.replace(/\s+$/, '')
    return `${base}${base ? '\n\n' : ''}${SEE_ALSO_HEADING}\n\n${items.join('\n')}\n`
  }
  let end = lines.length
  for (let i = heading + 1; i < lines.length; i++) {
    if (!entries[i]?.code && HEADING_PATTERN.test(lines[i] ?? '')) {
      end = i
      break
    }
  }
  // Insert after the last non-blank line of the section, so its spacing stays.
  let last = end - 1
  while (last > heading && !(lines[last] ?? '').trim()) last--
  lines.splice(last + 1, 0, ...items)
  return lines.join('\n')
}
