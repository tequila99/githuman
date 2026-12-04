/** Trims every value, drops blanks and removes duplicates, keeping the order. */
export function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values.map(value => value.trim()).filter(Boolean))]
}

/** Length of the text in Unicode code points. */
export function codepoints(text: string): number {
  return Array.from(text).length
}
