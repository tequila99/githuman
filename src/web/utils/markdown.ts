import { headingSlug } from '../../shared/utils/heading-slug.ts'
import { APP_ICONS } from '@/constants/icons'
import MarkdownIt, { type Env, type Token } from 'markdown-it'
import { NOTE_ASSET_ID_PATTERN } from '../../shared/notes/asset-formats.ts'
import { matchWikiLinkAt } from '../../shared/wiki/links.ts'
import { isRecord } from '@/utils/guards'
import {
  FILE_URI_PATTERN,
  PROJECT_FILE_INVALID_QUERY,
  PROJECT_FILE_ROUTE
} from '../../shared/project-files/constants.ts'

// A rewritten file link: the open route, with an optional base path and "#" prefix.
const OPEN_ROUTE_LINK = new RegExp(
  '^(?:/[^?#]*)?#?' + PROJECT_FILE_ROUTE.replaceAll('/', '\\/') + '\\?'
)
// A rewritten link to an error: the original target is not a project file.
const INVALID_LINK = new RegExp('[?&]' + PROJECT_FILE_INVALID_QUERY + '(?:&|$)')

// A table sits in this box. The box scrolls a wide table, so the table can fill the column.
const TABLE_WRAPPER_CLASS = 'md-table'

// Same-origin note attachment URL. The server and the renderer share one
// identifier pattern, so a new asset format cannot be accepted by only one side.
const NOTE_ASSET_URL = new RegExp(
  '^/api/notes/assets/' + NOTE_ASSET_ID_PATTERN.slice(1)
)

// A bare URL that the editor reads as a GFM autolink literal. A URL after
// "<", "](", a backtick or a word character is a different construct.
const BARE_URL = /(?<![<`\w]|\]\()(?:https?:\/\/|www\.)[^\s<>]+/gi
// An escaped ASCII punctuation character. An escaped backslash also matches,
// so the next character after it is not read as escaped. Brackets are not
// included: a reference definition in another block can make them a link.
const ESCAPED_PUNCTUATION = /\\([!-/:-@\\^_`{-~])/g
// Blocks whose text is shown as is. A URL in them is not a link.
const LITERAL_BLOCKS = new Set(['fence', 'code_block', 'html_block'])

// Output goes into v-html, so this is the trust boundary: raw HTML in the
// source is escaped (html: false), markdown-it's default link validation
// rejects unsafe URLs. Only local note attachments can render as images.
// This parser also renders agent messages, so image rendering there is limited
// to the same attachments: no external image URL can load from message text.
const md = new MarkdownIt({ html: false, linkify: false, breaks: false })
// The renderer is synchronous, so one module variable can carry the rewrite
// function of the current render. Other parser calls see no rewrite function.
let currentFileLink: ((href: string) => string) | undefined
// The wikilink resolver of the current render, the same way as currentFileLink.
let currentWikiLink: RenderEnv['wikiLink']
// A file: link is valid only when this render rewrites it to an internal route.
const validateLink = md.validateLink.bind(md)
md.validateLink = href =>
  validateLink(href) ||
  (currentFileLink !== undefined &&
    FILE_URI_PATTERN.test(href) &&
    OPEN_ROUTE_LINK.test(currentFileLink(href)))
const renderImage = md.renderer.rules.image!
md.renderer.rules.image = (tokens, index, options, env, self) => {
  const source = String(tokens[index]?.attrGet('src') ?? '')
  if (!env?.disableImages && NOTE_ASSET_URL.test(source)) {
    return renderImage(tokens, index, options, env, self)
  }
  return md.utils.escapeHtml(tokens[index]?.content ?? '')
}
// A separate parser compares image syntax, including unsupported image sources.
const imageParser = new MarkdownIt({ html: false })
// The editor follows CommonMark: a block HTML tag such as <iframe> ends a list
// item or paragraph. The signature parser needs the same block rules.
// The renderer escapes HTML, so it keeps such a tag as text in the paragraph.
// After the editor adds a blank line, the tag text shows as a new paragraph.
// The text stays the same, so this change in position is accepted (#192).
// Inline HTML stays text, so `<span>` and `\<span>` give the same signature.
const signatureParser = new MarkdownIt({ html: true }).disable('html_inline')

const renderLinkOpen =
  md.renderer.rules.link_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx]
  const title = token?.attrGet('title')
  if (title && token?.attrs) {
    token.attrs = token.attrs.filter(([name]) => name !== 'title')
    token.attrSet('data-tooltip', title)
  }
  const href = token?.attrGet('href')
  if (href && typeof env?.fileLink === 'function') {
    const rewritten = env.fileLink(href)
    token?.attrSet('href', rewritten)
    // The error page hides where the link led, so the tooltip shows it.
    if (INVALID_LINK.test(rewritten) && !title) {
      token?.attrSet('data-tooltip', href)
    }
  }
  token?.attrSet('target', '_blank')
  token?.attrSet('rel', 'noopener noreferrer')
  return renderLinkOpen(tokens, idx, options, env, self)
}

// markdown-it has no own table rules, so the wrapper adds markup around the default output.
const renderTableOpen =
  md.renderer.rules.table_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))
const renderTableClose =
  md.renderer.rules.table_close ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))
md.renderer.rules.table_open = (tokens, idx, options, env, self) =>
  `<div class="${TABLE_WRAPPER_CLASS}">\n` +
  renderTableOpen(tokens, idx, options, env, self)
md.renderer.rules.table_close = (tokens, idx, options, env, self) =>
  renderTableClose(tokens, idx, options, env, self) + '</div>\n'

// Code blocks get a copy button. It is static markup (the code itself is
// escaped by the default renderer) and the page wires the click. Mermaid
// sources are left alone: they are replaced by the diagram they draw.
const defaultFence = md.renderer.rules.fence

md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const rendered = defaultFence
    ? defaultFence(tokens, idx, options, env, self)
    : self.renderToken(tokens, idx, options)
  const language = tokens[idx]?.info.trim().split(/\s+/)[0]
  if (language === 'mermaid') return rendered
  const copyLabel = env?.copyLabel
  const label = md.utils.escapeHtml(
    typeof copyLabel === 'string' ? copyLabel : 'Copy'
  )
  return (
    '<div class="agent-code">' +
    `<button type="button" class="agent-code__copy" data-copy data-tooltip="${label}" aria-label="${label}">` +
    `<svg class="agent-code__copy-icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="${APP_ICONS.copy}"/></svg>` +
    `<svg class="agent-code__done-icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="${APP_ICONS.done}"/></svg>` +
    '</button>' +
    rendered +
    '</div>'
  )
}

const defaultHeadingOpen = md.renderer.rules.heading_open
md.renderer.rules.heading_open = (tokens, index, options, env, self) => {
  if (env?.headingAnchors) {
    const text = (tokens[index + 1]?.children ?? [])
      .map(token =>
        token.type === 'text' || token.type === 'code_inline'
          ? token.content
          : token.type === 'softbreak'
            ? ' '
            : ''
      )
      .join('')
    const slug = headingSlug(text)
    const counts: Map<string, number> =
      env.headingCounts instanceof Map
        ? env.headingCounts
        : new Map<string, number>()
    env.headingCounts = counts
    const count = counts.get(slug) ?? 0
    counts.set(slug, count + 1)
    tokens[index]?.attrSet('id', count ? `${slug}-${count}` : slug)
  }
  return defaultHeadingOpen
    ? defaultHeadingOpen(tokens, index, options, env, self)
    : self.renderToken(tokens, index, options)
}

/** Where a wikilink leads. The page component resolves it against its wiki. */
export interface WikiLinkTarget {
  href: string
  resolved: boolean
}

// [[slug]] links exist only in wiki pages: other text keeps the brackets as text.
// The rule runs after the escape and code rules, so `[[x]]` and \[[x]] stay text.
md.inline.ruler.before('link', 'wikilink', (state, silent) => {
  if (!currentWikiLink) return false
  const link = matchWikiLinkAt(state.src, state.pos)
  if (!link) return false
  if (!silent) {
    const token = state.push('wikilink', '', 0)
    token.meta = { ...link }
  }
  state.pos = link.end
  return true
})
md.renderer.rules.wikilink = (tokens, index) => {
  const meta: unknown = tokens[index]?.meta
  if (!currentWikiLink || !isRecord(meta) || typeof meta.target !== 'string') {
    return ''
  }
  const link = {
    target: meta.target,
    heading: typeof meta.heading === 'string' ? meta.heading : null,
    label: typeof meta.label === 'string' ? meta.label : null
  }
  const target = currentWikiLink(link.target, link.heading)
  const label =
    link.label ||
    (link.heading ? `${link.target}#${link.heading}` : link.target)
  const escape = md.utils.escapeHtml
  const broken = target.resolved ? '' : ' wiki-link--broken'
  return (
    `<a class="wiki-link${broken}" href="${escape(target.href)}"` +
    ` data-wiki-target="${escape(link.target)}"` +
    (link.heading ? ` data-wiki-heading="${escape(link.heading)}"` : '') +
    `>${escape(label)}</a>`
  )
}

interface RenderEnv extends Env {
  /** Resolves [[slug]] links; without it the brackets stay text. */
  wikiLink?:
    | ((target: string, heading: string | null) => WikiLinkTarget)
    | undefined
  disableImages?: boolean | undefined
  headingAnchors?: boolean
  /** Accessible name of the copy button on code blocks. */
  copyLabel?: string
  fileLink?: ((href: string) => string) | undefined
}

function memoize(rewrite: (href: string) => string): (href: string) => string {
  const cache = new Map<string, string>()
  return href => {
    let result = cache.get(href)
    if (result === undefined) {
      result = rewrite(href)
      cache.set(href, result)
    }
    return result
  }
}

export function renderMarkdown(source: string, env: RenderEnv = {}): string {
  // The parser and the renderer both rewrite each file link: cache per render.
  const fileLink = env.fileLink && memoize(env.fileLink)
  currentFileLink = fileLink
  currentWikiLink = env.wikiLink
  const renderEnv = { ...env, fileLink }
  try {
    return md.render(
      source,
      env.headingAnchors
        ? { ...renderEnv, headingCounts: new Map<string, number>() }
        : renderEnv
    )
  } finally {
    currentFileLink = undefined
    currentWikiLink = undefined
  }
}

/** Extract visible text without building HTML or starting Markdown UI effects. */
export function markdownText(source: string): string {
  const parts: string[] = []
  function visit(tokens: Token[]) {
    for (const token of tokens) {
      if (token.children) {
        visit(token.children)
      } else if (
        token.type === 'text' ||
        token.type === 'code_inline' ||
        token.type === 'code_block' ||
        token.type === 'fence'
      ) {
        parts.push(token.content)
      }
      if (
        token.type === 'softbreak' ||
        token.type === 'hardbreak' ||
        (token.block && token.nesting !== 1)
      ) {
        parts.push(' ')
      }
    }
  }
  visit(md.parse(source, {}))
  return parts.join('').replace(/\s+/g, ' ').trim()
}

/** Read fences from the parser so preview identities include blocks that failed to render. */
export function extractDiagramSources(source: string): string[] {
  return md
    .parse(source, {})
    .filter(
      token =>
        token.type === 'fence' &&
        token.info.trim().split(/\s+/)[0] === 'mermaid'
    )
    .map(token => token.content)
}

interface SignatureItem {
  type: string
  tag: string
  info: string
  attrs: [string, string | number][]
  content?: string | undefined
  children?: SignatureItem[] | undefined
  marks?: string[] | undefined
}

/**
 * The editor writes a bare URL, and a link whose text equals its target, as
 * `<url>`. A mail address gets the same form: `[a@b.c](mailto:a@b.c)` becomes
 * `<a@b.c>`. Such a link has no other target or text, so it counts as plain
 * text of that URL; no content is lost. Emphasis inside the link is kept, because
 * the editor moves it outside: `[*url*](url)` becomes `*<url>*`.
 * Returns the index of the matching `link_close`.
 */
function selfLinkClose(tokens: Token[], open: number): number | undefined {
  const token = tokens[open]!
  if (token.type !== 'link_open') return undefined
  // Escaped characters make separate text tokens, so collect all of them.
  let text: string | undefined
  for (let index = open + 1; index < tokens.length; index++) {
    const inner = tokens[index]!
    if (inner.type === 'link_close') {
      const self =
        text !== undefined &&
        (token.markup === 'autolink' ||
          (!token.attrGet('title') &&
            (text === token.attrGet('href') ||
              token.attrGet('href') === 'mailto:' + text)))
      return self ? index : undefined
    }
    if (inner.type === 'text') {
      text = (text ?? '') + inner.content
    } else if (!/^(em|strong|s)_(open|close)$/.test(inner.type)) {
      return undefined
    }
  }
  return undefined
}

function markdownSignature(tokens: Token[]): SignatureItem[] {
  const items: SignatureItem[] = []
  const marks: string[] = []
  const selfLinkCloses = new Set<number>()
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!
    const close = selfLinkClose(tokens, index)
    if (close !== undefined) {
      selfLinkCloses.add(close)
      continue
    }
    if (selfLinkCloses.has(index)) continue
    // Compare formatting on content, independent of link and emphasis nesting order.
    if (/^(em|strong|s|link)_open$/.test(token.type)) {
      marks.push(
        JSON.stringify({
          type: token.type,
          attrs: [...(token.attrs ?? [])].sort(([a], [b]) => a.localeCompare(b))
        })
      )
      continue
    }
    if (/^(em|strong|s|link)_close$/.test(token.type)) {
      marks.pop()
      continue
    }
    if (token.type === 'text' && !token.content) continue
    const activeMarks = marks.length ? [...marks].sort() : undefined
    items.push({
      marks: activeMarks,
      type: token.type,
      tag: token.tag,
      // Escaping changes Markdown spelling, not the visible text.
      // The text_join rule converts escaped text_special tokens to text tokens.
      // The editor numbers ordered list items again from the list start (#209).
      // The rendered list ignores item numbers, so no content is lost.
      info:
        token.type === 'text' || token.type === 'list_item_open'
          ? ''
          : token.info,
      attrs: [...(token.attrs ?? [])].sort(([a], [b]) => a.localeCompare(b)),
      content: token.children ? undefined : token.content,
      children: token.children ? markdownSignature(token.children) : undefined
    })
  }
  return items.reduce<SignatureItem[]>((merged, item) => {
    const last = merged.at(-1)
    if (
      last?.type === 'text' &&
      item.type === 'text' &&
      JSON.stringify(last.marks) === JSON.stringify(item.marks)
    ) {
      last.content = (last.content ?? '') + (item.content ?? '')
    } else {
      merged.push(item)
    }
    return merged
  }, [])
}

/** Compare parsed content so visual-editor normalization cannot hide unsupported syntax loss. */
export function sameMarkdownContent(before: string, after: string): boolean {
  return (
    JSON.stringify(markdownSignature(signatureParser.parse(before, {}))) ===
    JSON.stringify(markdownSignature(signatureParser.parse(after, {})))
  )
}

export function hasUnsupportedMarkdownImages(source: string): boolean {
  return imageParser
    .parse(source, {})
    .some(token =>
      token.children?.some(
        child =>
          child.type === 'image' &&
          !NOTE_ASSET_URL.test(String(child.attrGet('src') ?? '')) &&
          !/^https?:\/\//i.test(String(child.attrGet('src') ?? ''))
      )
    )
}

/**
 * True when plain text starts like a list item, ordered or bullet. The editor
 * must escape it, or the next parse turns the paragraph into a list.
 */
export function startsLikeListMarker(value: string): boolean {
  return /^\s*(?:\d+[.)]|[-+*])\s/.test(value)
}

interface UrlEscapes {
  line: number
  offset: number
  url: string
  clean: string
}

function countBackticks(text: string): number {
  return text.match(/`/g)?.length ?? 0
}

function applyUrlEscapes(lines: string[], changes: UrlEscapes[]): string[] {
  const result = [...lines]
  // Replace from the end of each line, so earlier offsets stay correct.
  const ordered = [...changes].sort(
    (a, b) => b.line - a.line || b.offset - a.offset
  )
  for (const change of ordered) {
    const line = result[change.line]!
    result[change.line] =
      line.slice(0, change.offset) +
      change.clean +
      line.slice(change.offset + change.url.length)
  }
  return result
}

/**
 * Remove URL escapes in one top-level block. When all changes together give
 * other parsed content, the function divides them into halves. Thus a bad URL
 * keeps its escapes, and each check parses only this block.
 */
function cleanBlockUrls(
  lines: string[],
  literal: (line: number) => boolean
): string[] | undefined {
  const changes: UrlEscapes[] = []
  // A code span can continue on the next line of the block.
  let backticks = 0
  lines.forEach((line, index) => {
    if (literal(index)) return
    for (const match of line.matchAll(BARE_URL)) {
      // An odd number of backticks before the URL puts it in a code span.
      // An incorrect result here is found by the parse check below.
      if ((backticks + countBackticks(line.slice(0, match.index))) % 2) continue
      const clean = match[0].replace(
        ESCAPED_PUNCTUATION,
        (escape, character: string) => (character === '\\' ? escape : character)
      )
      if (clean !== match[0]) {
        changes.push({ line: index, offset: match.index, url: match[0], clean })
      }
    }
    backticks += countBackticks(line)
  })
  if (!changes.length) return undefined
  const before = lines.join('\n')
  const accepted: UrlEscapes[] = []
  const pending = [changes]
  while (pending.length) {
    const group = pending.shift()!
    const after = applyUrlEscapes(lines, [...accepted, ...group]).join('\n')
    if (sameMarkdownContent(before, after)) {
      accepted.push(...group)
    } else if (group.length > 1) {
      const half = group.length >> 1
      pending.unshift(group.slice(0, half), group.slice(half))
    }
  }
  return accepted.length ? applyUrlEscapes(lines, accepted) : undefined
}

/**
 * Remove escapes inside bare URLs, for example `split\_by` from Web Clipper (#209).
 * The editor reads a bare URL as a link and keeps its backslashes, so the
 * target is wrong. Code and HTML blocks stay the same. A URL whose change
 * gives other parsed content keeps its escapes; other URLs are changed.
 */
export function normalizeBareUrlEscapes(source: string): string {
  if (!source.includes('\\')) return source
  const lines = source.split('\n')
  const tokens = signatureParser.parse(source, {})
  const literal = new Set<number>()
  for (const token of tokens) {
    if (LITERAL_BLOCKS.has(token.type) && token.map) {
      for (let line = token.map[0]; line < token.map[1]; line++) {
        literal.add(line)
      }
    }
  }
  let changed = false
  for (const token of tokens) {
    if (token.level !== 0 || token.nesting === -1 || !token.map) continue
    const [start, end] = token.map
    const cleaned = cleanBlockUrls(lines.slice(start, end), line =>
      literal.has(start + line)
    )
    if (cleaned) {
      lines.splice(start, end - start, ...cleaned)
      changed = true
    }
  }
  return changed ? lines.join('\n') : source
}

/** Remove editor placeholders without changing code blocks or inline HTML. */
export function normalizeNoteEmptyParagraphs(source: string): string {
  const lines = source.split('\n')
  const tokens = md.parse(source, {})
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]
    const inline = tokens[index + 1]
    if (
      token?.type === 'paragraph_open' &&
      token.level === 0 &&
      token.map &&
      inline?.type === 'inline' &&
      /^<br\s*\/?\s*>$/i.test(inline.content.trim())
    ) {
      for (let line = token.map[0]; line < token.map[1]; line++) {
        lines[line] = ''
      }
    }
  }
  return lines.join('\n')
}
