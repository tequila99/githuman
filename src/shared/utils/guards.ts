/** A plain object: not `null`, not an array. Narrows `JSON.parse` output before its fields are read. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** True when `value` is one of the literals in `values`; narrows to their union. */
export function isOneOf<T extends readonly string[]>(
  value: unknown,
  values: T
): value is T[number] {
  return (
    typeof value === 'string' && (values as readonly string[]).includes(value)
  )
}
