// Iterate lazily: a huge text must not become an array of code points.
export function truncateChars(text: string, max: number): string {
  let result = ''
  let count = 0
  for (const char of text) {
    if (count++ === max) break
    result += char
  }
  return result
}
