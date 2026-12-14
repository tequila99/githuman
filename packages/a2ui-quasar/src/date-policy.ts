function comparable(value: string, upper: boolean): number {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return Date.parse(value + (upper ? 'T23:59:59.999Z' : 'T00:00:00Z'))
  }
  if (/^\d{2}:\d{2}/.test(value)) value = '1970-01-01T' + value
  if (!/(Z|[+-]\d{2}:\d{2})$/i.test(value)) value += 'Z'
  return Date.parse(value)
}
export function isDateInRange(
  value: string,
  min?: string,
  max?: string
): boolean {
  if (!value) return true
  const actual = comparable(value, false)
  if (!Number.isFinite(actual)) return false
  return (
    (!min || actual >= comparable(min, false)) &&
    (!max || actual <= comparable(max, true))
  )
}
