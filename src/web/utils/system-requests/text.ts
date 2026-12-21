// Longest reason text of an agent that the host shows (ADR 0169).
export const AGENT_REASON_MAX = 300
// Longest label of a template, preset or option in a choice list.
export const OPTION_LABEL_MAX = 120
// Longest name of a wiki that comes from an agent proposal.
export const AGENT_NAME_MAX = 80
// Most lines of agent text that the host shows.
export const AGENT_TEXT_MAX_LINES = 6

const ELLIPSIS = '…'
// Control characters except the line feed, and the bidirectional overrides.
const UNSAFE_CHARS = /(?!\n)[\p{Cc}\p{Bidi_Control}]/gu
// ASCII punctuation: a backslash before it removes any Markdown meaning.
const MARKDOWN_PUNCTUATION = /[!-/:-@[-`{-~]/g

/**
 * Text for a Text component, which renders Markdown. Every punctuation mark is
 * escaped, so external text cannot make a link, a list, a heading or HTML.
 */
export function plainText(value: string): string {
  return value.replace(UNSAFE_CHARS, '').replace(MARKDOWN_PUNCTUATION, '\\$&')
}

/** The first `max` code points of a line; a cut ends with an ellipsis within `max`. */
function clip(line: string, max: number): string {
  const points = Array.from(line)
  return points.length > max
    ? `${points.slice(0, Math.max(max - 1, 0)).join('')}${ELLIPSIS}`
    : line
}

/** One line of external text, cut to `max` characters. */
export function limitLine(value: string, max: number): string {
  return clip(value.replace(UNSAFE_CHARS, '').replace(/\s+/g, ' ').trim(), max)
}

/**
 * Lines of external text for the agent text area. The whole text is cut to
 * `max` characters and to `AGENT_TEXT_MAX_LINES` lines; a cut ends with an
 * ellipsis that counts in the limit. Empty lines are dropped.
 */
export function limitAgentText(value: string, max: number): string[] {
  const lines = value
    .replace(UNSAFE_CHARS, '')
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(line => line.length > 0)
  const result: string[] = []
  let used = 0
  let cut = false
  for (const line of lines) {
    const points = Array.from(line)
    if (result.length === AGENT_TEXT_MAX_LINES) {
      cut = true
      break
    }
    if (points.length > max - used) {
      if (max - used > 0) result.push(points.slice(0, max - used).join(''))
      used = max
      cut = true
      break
    }
    result.push(line)
    used += points.length
  }
  if (!cut || result.length === 0) return result
  const last = Array.from(result[result.length - 1] ?? '')
  // The ellipsis takes the place of one character when the budget is full.
  if (used + 1 > max) last.pop()
  result[result.length - 1] = `${last.join('')}${ELLIPSIS}`
  return result
}
