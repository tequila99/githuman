/** Trims every value, drops blanks and removes duplicates, keeping the order. */
export function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values.map(value => value.trim()).filter(Boolean))]
}

/**
 * Orders strings by UTF-16 code units. The order does not depend on the locale,
 * so the server and every browser give the same result.
 */
export function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** Length of the text in Unicode code points. */
export function codepoints(text: string): number {
  return Array.from(text).length
}
