import { noteProperties, splitNote } from '../notes/document.ts'
import { errorMessage } from '../utils/error-message.ts'
import { isUtcIsoTimestamp } from '../utils/date.ts'
import { isOneOf } from '../utils/guards.ts'
import { uniqueStrings } from '../utils/strings.ts'
import { stringify } from 'yaml'
import { WIKI_PAGE_TYPES } from './constants.ts'
import { parseWikiLinks } from './links.ts'
import type { WikiPageType } from './types.ts'

export interface WikiPageFrontmatter {
  title: string
  type: WikiPageType
  tags: string[]
  created: string
  updated: string
  sources: string[]
}

export interface ParsedWikiPage {
  /** Null when the frontmatter of an ordinary page is invalid. */
  frontmatter: WikiPageFrontmatter | null
  /** Body after the frontmatter. It is available also for an invalid page. */
  body: string
  errors: string[]
}

function stringList(value: unknown, field: string, errors: string[]) {
  if (
    !Array.isArray(value) ||
    value.some(item => typeof item !== 'string' || !item.trim())
  ) {
    errors.push(`${field} must be a list of non-empty strings`)
    return []
  }
  return uniqueStrings(value.map(item => String(item)))
}

function utcDate(value: unknown, field: string, errors: string[]) {
  if (!isUtcIsoTimestamp(value)) {
    errors.push(`${field} must be an ISO 8601 UTC timestamp`)
    return ''
  }
  return value
}

/** Splits a page into frontmatter and body. YAML is parsed as data only. */
export function parseWikiPage(text: string, system = false): ParsedWikiPage {
  let body = text
  let properties
  try {
    body = splitNote(text).body
    properties = noteProperties(text)
  } catch (error) {
    return { frontmatter: null, body, errors: [errorMessage(error)] }
  }
  if (system) return { frontmatter: null, body, errors: [] }
  const values = new Map(properties.map(item => [item.key, item.value]))
  const errors: string[] = []
  const title = values.get('title')
  if (typeof title !== 'string' || !title.trim()) {
    errors.push('title must be a non-empty string')
  }
  const type = values.get('type')
  if (!isOneOf(type, WIKI_PAGE_TYPES)) {
    errors.push(`type must be one of ${WIKI_PAGE_TYPES.join(', ')}`)
  }
  const tags = stringList(values.get('tags') ?? [], 'tags', errors)
  const sources = stringList(values.get('sources') ?? [], 'sources', errors)
  const created = utcDate(values.get('created'), 'created', errors)
  const updated = utcDate(values.get('updated'), 'updated', errors)
  if (errors.length || !isOneOf(type, WIKI_PAGE_TYPES)) {
    return { frontmatter: null, body, errors }
  }
  return {
    frontmatter: {
      title: String(title).trim(),
      type,
      tags,
      created,
      updated,
      sources
    },
    body,
    errors
  }
}

/**
 * Builds exact page bytes. The server owns the dates, so the same page gives
 * the same text until a field changes. Line endings are normalized to LF.
 */
export function formatWikiPage(
  frontmatter: WikiPageFrontmatter,
  body: string
): string {
  const yaml = stringify(
    {
      title: frontmatter.title,
      type: frontmatter.type,
      tags: frontmatter.tags,
      created: frontmatter.created,
      updated: frontmatter.updated,
      sources: frontmatter.sources
    },
    { lineWidth: 0 }
  )
  const text = body.replace(/\r\n/g, '\n').replace(/\s+$/, '')
  return `---\n${yaml}---\n${text}\n`
}

/** Plain text of a body: no frontmatter, code fences, links syntax or markup. */
export function plainWikiText(body: string): string {
  const text = body.replace(
    /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[^\n]*$/gm,
    ' '
  )
  let plain = ''
  let cursor = 0
  for (const link of parseWikiLinks(text)) {
    plain += text.slice(cursor, link.start) + (link.label ?? link.target)
    cursor = link.end
  }
  return (plain + text.slice(cursor))
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
