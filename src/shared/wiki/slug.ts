import {
  WIKI_LOG_ARCHIVE_PATTERN,
  WIKI_RESERVED_SLUGS,
  WIKI_SLUG_MAX,
  WIKI_SLUG_PATTERN
} from './constants.ts'
import { isOneOf } from '../utils/guards.ts'
import {
  slugify as generalSlugify,
  uniqueSlug as generalUniqueSlug
} from '../utils/slug.ts'

/** Lowercase ASCII slug of free text, at most WIKI_SLUG_MAX characters. */
export function slugify(text: string): string {
  return generalSlugify(text, WIKI_SLUG_MAX)
}

/** A slug for a wiki directory that is not in `taken`. */
export function uniqueSlug(text: string, taken: ReadonlySet<string>): string {
  return generalUniqueSlug(text, taken, {
    max: WIKI_SLUG_MAX,
    fallback: 'wiki'
  })
}

export function isValidSlug(slug: string): boolean {
  return slug.length <= WIKI_SLUG_MAX && WIKI_SLUG_PATTERN.test(slug)
}

/** index, log and log archives. They have no frontmatter of ordinary pages. */
export function isSystemSlug(slug: string): boolean {
  return (
    isOneOf(slug, WIKI_RESERVED_SLUGS) || WIKI_LOG_ARCHIVE_PATTERN.test(slug)
  )
}
