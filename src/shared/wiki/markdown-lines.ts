// Use the same fence grammar for links, headings and structural edits.
const FENCE_PATTERN = /^ {0,3}(`{3,}|~{3,})/

/** Marks fenced code, including opening and closing lines, without changing offsets. */
export function* wikiMarkdownLines(markdown: string) {
  let fence: string | null = null
  let offset = 0
  let index = 0
  for (const text of markdown.split('\n')) {
    const marker = FENCE_PATTERN.exec(text)?.[1]
    const code = fence !== null || marker !== undefined
    if (fence) {
      if (
        marker &&
        marker[0] === fence[0] &&
        marker.length >= fence.length &&
        !text.slice(text.indexOf(marker) + marker.length).trim()
      ) {
        fence = null
      }
    } else if (marker) {
      fence = marker
    }
    yield { text, index, offset, code, fenceAfter: fence }
    offset += text.length + 1
    index++
  }
}
