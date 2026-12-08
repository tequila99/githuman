import { sha256Hex } from '../../utils/hash.ts'
import { WIKI_PAGE_MAX_BYTES } from '../../../shared/wiki/constants.ts'
import { isValidSlug, isSystemSlug } from '../../../shared/wiki/slug.ts'
import { parseWikiLinks } from '../../../shared/wiki/links.ts'
import { parseWikiPage, plainWikiText } from '../../../shared/wiki/page.ts'
import { normalizeSearch } from '../../../shared/artifacts/search.ts'
import { codepoints } from '../../../shared/utils/strings.ts'
import { canonicalJson } from '../../../shared/utils/canonical-json.ts'
import type {
  WikiPageRow,
  WikiSearchDocument
} from '../../repositories/wiki.repo.ts'

export interface WikiPageProjection {
  row: WikiPageRow
  targets: string[]
  search: WikiSearchDocument | null
}

/**
 * Builds the projection of one Markdown file. The scanner and the writer share
 * this function, so a published package has the same rows as a later rescan.
 */
export function projectWikiText(
  slug: string,
  text: string,
  bytes = Buffer.byteLength(text)
): WikiPageProjection {
  const system = isSystemSlug(slug)
  const hash = sha256Hex(text)
  const invalid = (errors: string[], body = ''): WikiPageProjection => ({
    row: {
      slug,
      system,
      valid: false,
      title: slug,
      type: null,
      tags: [],
      sources: [],
      created: null,
      updated: null,
      errors,
      hash,
      bytes,
      bodyChars: codepoints(body)
    },
    targets: parseWikiLinks(body).map(link => link.target),
    search: null
  })
  if (bytes > WIKI_PAGE_MAX_BYTES) {
    return invalid(['The file is larger than 1 MiB.'])
  }
  const parsed = parseWikiPage(text, system)
  const errors = [...parsed.errors]
  if (!isValidSlug(slug)) {
    errors.unshift(
      'The file name is not a valid slug: use lowercase Latin letters, digits and hyphens.'
    )
  }
  if (errors.length || (!system && !parsed.frontmatter)) {
    return invalid(errors, parsed.body)
  }
  const targets = parseWikiLinks(parsed.body).map(link => link.target)
  const front = parsed.frontmatter
  const plain = plainWikiText(parsed.body)
  return {
    row: {
      slug,
      system,
      valid: true,
      title: front?.title ?? /^# +(.+?)\s*$/m.exec(parsed.body)?.[1] ?? slug,
      type: front?.type ?? null,
      tags: front?.tags ?? [],
      sources: front?.sources ?? [],
      created: front?.created ?? null,
      updated: front?.updated ?? null,
      errors: [],
      hash,
      bytes,
      bodyChars: codepoints(plain)
    },
    targets,
    search:
      system || !front
        ? null
        : {
            title: normalizeSearch(front.title),
            body: normalizeSearch(parsed.body),
            plain
          }
  }
}

/**
 * Hash of every ordinary page file. It changes when a page changes, and the
 * rebuilt index and log do not change it. A report is stale when it differs.
 */
export function manifestOf(
  pages: { slug: string; hash: string; system: boolean }[]
): string {
  return sha256Hex(
    canonicalJson(
      pages
        .filter(page => !page.system)
        .map(page => [page.slug, page.hash] as const)
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    )
  )
}
