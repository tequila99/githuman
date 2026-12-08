import { parseWikiLinks, type WikiLink } from './links.ts'
import { wikiMarkdownLines } from './markdown-lines.ts'
import { uniqueStrings } from '../utils/strings.ts'
import type { WikiPageType } from './types.ts'

// A merge of more pages is a different task. Ask for several smaller merges.
export const WIKI_MERGE_MAX_SOURCES = 10
// ATX heading: the text between the hashes and the optional closing hashes.
const HEADING_PATTERN = /^ {0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/
const SEE_ALSO_HEADING = '## See Also'

export interface WikiMergePage {
  slug: string
  title: string
  type: WikiPageType
  tags: string[]
  sources: string[]
  body: string
}

export interface WikiMergeInput {
  /** The page that stays. */
  target: WikiMergePage
  /** Pages that move into the target, in reading order. */
  from: WikiMergePage[]
  /** Every other ordinary page. Their links to the merged pages are rewritten. */
  others: { slug: string; body: string }[]
}

export interface WikiMergePlan {
  merged: Pick<WikiMergePage, 'title' | 'type' | 'tags' | 'sources' | 'body'>
  /** New body of each other page that links to a merged page. */
  rewrites: Map<string, string>
  /** Number of link tokens that the plan retargeted. */
  rewrittenLinks: number
}

export class WikiMergeError extends Error {}

/**
 * Plans a merge without rewording. The target keeps its text. Each moved page
 * follows under a heading with its title, so no fact is lost. Links are
 * retargeted with the shared link grammar, so code and escapes stay text.
 * The planner refuses when an anchor would become missing or ambiguous.
 */
export function planMerge(input: WikiMergeInput): WikiMergePlan {
  const { target, from, others } = input
  if (!from.length || from.length > WIKI_MERGE_MAX_SOURCES) {
    throw new WikiMergeError(
      `Merge 1 to ${WIKI_MERGE_MAX_SOURCES} pages at a time.`
    )
  }
  const moved = new Set(from.map(page => page.slug))
  if (moved.size !== from.length || moved.has(target.slug)) {
    throw new WikiMergeError('The merge lists a page twice.')
  }
  for (const page of [target, ...from]) {
    if (page.type === 'source') {
      throw new WikiMergeError(`The source page ${page.slug} is not merged.`)
    }
    if (page.type !== target.type) {
      throw new WikiMergeError(
        `The page ${page.slug} has another type than ${target.slug}.`
      )
    }
  }
  const combined = joinBodies(target, from)
  checkAnchors(target, from, others, combined)
  let rewrittenLinks = 0
  const retarget = (body: string): string => {
    const links = parseWikiLinks(body).filter(link => moved.has(link.target))
    let next = body
    for (const link of links.toReversed()) {
      next =
        next.slice(0, link.start) +
        token(link, target.slug) +
        next.slice(link.end)
      rewrittenLinks++
    }
    return next
  }
  const merged = dropSelfSeeAlso(retarget(combined), target.slug)
  const rewrites = new Map<string, string>()
  for (const page of others) {
    const next = retarget(page.body)
    if (next !== page.body) rewrites.set(page.slug, next)
  }
  return {
    merged: {
      title: target.title,
      type: target.type,
      tags: uniqueStrings([...target.tags, ...from.flatMap(page => page.tags)]),
      sources: uniqueStrings([
        ...target.sources,
        ...from.flatMap(page => page.sources)
      ]),
      body: merged
    },
    rewrites,
    rewrittenLinks
  }
}

function joinBodies(target: WikiMergePage, from: WikiMergePage[]): string {
  const parts = [target.body.replace(/\s+$/, '')]
  for (const page of from) {
    const title = page.title.replace(/\s+/g, ' ').trim()
    parts.push(`## ${title}\n\n${page.body.trim()}`)
  }
  return `${parts.filter(Boolean).join('\n\n')}\n`
}

/** Link token with a new target. The heading and the label stay as written. */
function token(link: WikiLink, slug: string): string {
  const heading = link.heading === null ? '' : `#${link.heading}`
  const label = link.label === null ? '' : `|${link.label}`
  return `[[${slug}${heading}${label}]]`
}

function headingKey(text: string): string {
  return text.trim().toLowerCase()
}

/** Heading texts of a body, outside fenced code. */
function headings(body: string): string[] {
  const result: string[] = []
  for (const line of wikiMarkdownLines(body)) {
    if (line.code) continue
    const text = HEADING_PATTERN.exec(line.text)?.[1]
    if (text) result.push(headingKey(text))
  }
  return result
}

/**
 * An inbound link with an anchor needs exactly one heading with that text in
 * the merged page. Zero or two headings make the anchor wrong or ambiguous.
 */
function checkAnchors(
  target: WikiMergePage,
  from: WikiMergePage[],
  others: { slug: string; body: string }[],
  combined: string
): void {
  const counts = new Map<string, number>()
  for (const key of headings(combined)) {
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const affected = new Set([target.slug, ...from.map(page => page.slug)])
  const sources = [
    ...others,
    { slug: target.slug, body: target.body },
    ...from.map(page => ({ slug: page.slug, body: page.body }))
  ]
  for (const page of sources) {
    for (const link of parseWikiLinks(page.body)) {
      if (!affected.has(link.target) || !link.heading) continue
      const count = counts.get(headingKey(link.heading)) ?? 0
      if (count !== 1) {
        throw new WikiMergeError(
          count === 0
            ? `The link [[${link.target}#${link.heading}]] in ${page.slug} has no matching heading after the merge.`
            : `The heading "${link.heading}" appears ${count} times after the merge, so [[${link.target}#${link.heading}]] in ${page.slug} would be ambiguous.`
        )
      }
    }
  }
}

/**
 * Removes list items that link only to the merged page from See Also sections
 * of the merged page. Links in prose stay. An emptied section goes too.
 */
function dropSelfSeeAlso(body: string, slug: string): string {
  const self = new RegExp(
    `^\\s*[-*+]\\s*\\[\\[${slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[#|][^\\]]*)?\\]\\]\\s*$`
  )
  const out: string[] = []
  let section: { start: number; kept: number } | null = null
  const closeSection = () => {
    if (section && section.kept === 0) {
      out.length = section.start
      // Drop the blank line that separated the removed section.
      while (out.length && !out[out.length - 1]?.trim()) out.pop()
    }
    section = null
  }
  for (const entry of wikiMarkdownLines(body)) {
    const line = entry.text
    if (entry.code) {
      if (section) section.kept++
      out.push(line)
      continue
    }
    if (line.trimEnd() === SEE_ALSO_HEADING) {
      closeSection()
      section = { start: out.length, kept: 0 }
      out.push(line)
      continue
    }
    if (section) {
      if (/^ {0,3}#{1,6}[ \t]/.test(line)) {
        closeSection()
      } else if (self.test(line)) {
        continue
      } else if (line.trim()) {
        section.kept++
      }
    }
    out.push(line)
  }
  closeSection()
  return `${out.join('\n').replace(/\s+$/, '')}\n`
}
