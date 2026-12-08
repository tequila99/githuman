import { WIKI_PAGE_TYPES } from '../../../shared/wiki/constants.ts'
import type { WikiLanguage, WikiPageType } from '../../../shared/wiki/types.ts'
import type { WikiRow } from '../../repositories/wiki.repo.ts'

// Headings of system pages follow the wiki language. Page bodies are not translated.
const TEXT: Record<
  WikiLanguage,
  {
    index: string
    log: string
    empty: string
    types: Record<WikiPageType, string>
  }
> = {
  en: {
    index: 'Index',
    log: 'Log',
    empty: '_No pages yet._',
    types: {
      source: 'Sources',
      concept: 'Concepts',
      entity: 'Entities',
      synthesis: 'Syntheses',
      answer: 'Answers'
    }
  },
  ru: {
    index: 'Оглавление',
    log: 'Журнал',
    empty: '_Страниц пока нет._',
    types: {
      source: 'Источники',
      concept: 'Понятия',
      entity: 'Сущности',
      synthesis: 'Обобщения',
      answer: 'Ответы'
    }
  }
}
// Obsidian reads [[wikilinks]] when Markdown links are off.
const OBSIDIAN_APP = { useMarkdownLinks: false, newLinkFormat: 'shortest' }
// Version of the metadata export format.
const METADATA_SCHEMA_VERSION = 1

export interface IndexEntry {
  slug: string
  title: string
  type: WikiPageType | null
  tags: readonly string[]
  valid: boolean
  system: boolean
}

/**
 * Deterministic index: one section per type, pages by title, then slug.
 * Tags follow each link, so a reader can match a question by tag (ADR 0157).
 * Invalid and system pages are not listed.
 */
export function indexText(
  language: WikiLanguage,
  entries: Iterable<IndexEntry>
): string {
  const text = TEXT[language]
  const pages = [...entries].filter(page => page.valid && !page.system)
  const lines = [`# ${text.index}`, '']
  if (!pages.some(page => page.type)) {
    return [...lines, text.empty, ''].join('\n')
  }
  for (const type of WIKI_PAGE_TYPES) {
    const group = pages
      .filter(page => page.type === type)
      .sort(
        (a, b) =>
          a.title.localeCompare(b.title, language) ||
          (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0)
      )
    if (!group.length) continue
    lines.push(`## ${text.types[type]}`, '')
    for (const page of group) {
      // A pipe or bracket in the title would break the link label.
      const label = page.title.replace(/[[\]|]/g, ' ').trim()
      const tags = page.tags.length ? ` — ${page.tags.join(', ')}` : ''
      lines.push(`- [[${page.slug}|${label}]]${tags}`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

/** One log record in the form "## [YYYY-MM-DD] kind | subject". */
export function logEntry(at: string, kind: string, subject: string): string {
  return `## [${at.slice(0, 10)}] ${kind} | ${subject.replace(/\s+/g, ' ').trim()}\n`
}

export function initialLog(wiki: WikiRow): string {
  return `# ${TEXT[wiki.language].log}\n\n${logEntry(wiki.createdAt, 'init', wiki.name)}`
}

export function metadataText(wiki: WikiRow): string {
  return (
    JSON.stringify(
      {
        schemaVersion: METADATA_SCHEMA_VERSION,
        id: wiki.id,
        name: wiki.name,
        description: wiki.description,
        language: wiki.language,
        instructions: wiki.instructions,
        newPageLimit: wiki.newPageLimit,
        createdAt: wiki.createdAt,
        updatedAt: wiki.updatedAt
      },
      null,
      2
    ) + '\n'
  )
}

export function obsidianAppText(): string {
  return JSON.stringify(OBSIDIAN_APP, null, 2) + '\n'
}
