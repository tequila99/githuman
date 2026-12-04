// A fence opens with three or more backticks or tildes after up to three spaces.
const FENCE_PATTERN = /^ {0,3}(`{3,}|~{3,})/
// Inner text of a link: no brackets, pipes after the label, or line breaks.
const LINK_PATTERN =
  /\[\[([^[\]\n|#]*)(?:#([^[\]\n|]*))?(?:\|([^[\]\n]*))?\]\]/y

export interface WikiLink {
  /** Target exactly as written, trimmed. It can be an invalid slug. */
  target: string
  heading: string | null
  label: string | null
  /** UTF-16 offsets of the whole [[...]] token in the source text. */
  start: number
  end: number
}

/**
 * Finds [[slug]], [[slug|label]] and [[slug#heading]] tokens.
 * Fenced code, inline code and an escaped opening bracket are text, not links.
 * The server and the web renderer share this grammar.
 */
export function parseWikiLinks(markdown: string): WikiLink[] {
  const links: WikiLink[] = []
  let fence: string | null = null
  let offset = 0
  for (const line of markdown.split('\n')) {
    const lineStart = offset
    offset += line.length + 1
    const marker = FENCE_PATTERN.exec(line)?.[1]
    if (fence) {
      if (
        marker &&
        marker[0] === fence[0] &&
        marker.length >= fence.length &&
        !line.slice(line.indexOf(marker) + marker.length).trim()
      ) {
        fence = null
      }
      continue
    }
    if (marker) {
      fence = marker
      continue
    }
    scanLine(line, lineStart, links)
  }
  return links
}

/**
 * Reads one [[...]] token that starts exactly at `position`.
 * The web renderer calls it from a markdown-it inline rule, after code and escapes.
 */
export function matchWikiLinkAt(
  text: string,
  position: number
): WikiLink | null {
  if (text[position] !== '[' || text[position + 1] !== '[') return null
  LINK_PATTERN.lastIndex = position
  const match = LINK_PATTERN.exec(text)
  if (!match) return null
  return {
    target: (match[1] ?? '').trim(),
    heading: match[2] === undefined ? null : match[2].trim(),
    label: match[3] === undefined ? null : match[3].trim(),
    start: position,
    end: position + match[0].length
  }
}

function scanLine(line: string, base: number, links: WikiLink[]) {
  let i = 0
  while (i < line.length) {
    const char = line[i]
    if (char === '\\') {
      i += 2
      continue
    }
    if (char === '`') {
      let run = 1
      while (line[i + run] === '`') run++
      const ticks = '`'.repeat(run)
      let close = line.indexOf(ticks, i + run)
      // A longer run does not close a shorter code span.
      while (close !== -1 && line[close + run] === '`') {
        let skip = close
        while (line[skip] === '`') skip++
        close = line.indexOf(ticks, skip)
      }
      if (close === -1) {
        i += run
        continue
      }
      i = close + run
      continue
    }
    const link = matchWikiLinkAt(line, i)
    if (link) {
      links.push({ ...link, start: base + link.start, end: base + link.end })
      i = link.end
      continue
    }
    i++
  }
}
