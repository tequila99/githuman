// Match a numeric release triple with optional prerelease and build identifiers.
const VERSION_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/

export function parseReleaseVersion(version: unknown) {
  if (typeof version !== 'string') return undefined
  const match = VERSION_PATTERN.exec(version)
  if (!match) return undefined
  const numbers = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3])
  ] as const
  if (!numbers.every(Number.isSafeInteger)) return undefined
  return { numbers, prerelease: match[4] !== undefined }
}

export function isAtLeastRelease(
  version: unknown,
  minimum: readonly [number, number, number]
): boolean {
  const actual = parseReleaseVersion(version)
  if (!actual) return false
  for (const index of [0, 1, 2] as const) {
    const part = actual.numbers[index]
    if (part !== minimum[index]) return part > minimum[index]
  }
  return !actual.prerelease
}
