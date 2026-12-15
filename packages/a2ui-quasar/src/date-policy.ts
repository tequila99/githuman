type DateFieldType = 'date' | 'time' | 'datetime-local' | 'text'

export function dateFieldType(date: boolean, time: boolean): DateFieldType {
  if (date && time) return 'datetime-local'
  if (date) return 'date'
  return time ? 'time' : 'text'
}

export function normalizeDateValue(
  value: string | undefined,
  type: DateFieldType,
  bound?: 'min' | 'max'
) {
  if (!value) return ''
  if (type === 'text') return value
  if (type === 'date') return value.slice(0, 10)
  if (type === 'time') {
    const time = value.split('T')[1] ?? value
    if (/^\d{2}:\d{2}/.test(time)) return time.slice(0, 5)
    if (bound && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return bound === 'min' ? '00:00' : '23:59'
    }
    return ''
  }
  if (bound && value.length === 10) {
    return value + (bound === 'min' ? 'T00:00' : 'T23:59')
  }
  return value.slice(0, 16)
}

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
