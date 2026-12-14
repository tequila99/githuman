export function safeHttpUrl(value: unknown): string | null {
  if (
    typeof value !== 'string' ||
    value !== value.trim() ||
    value
      .split('')
      .some(char => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127)
  ) {
    return null
  }
  if (!/^https?:\/\//i.test(value)) return null
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') &&
      !url.username &&
      !url.password
      ? url.href
      : null
  } catch {
    return null
  }
}
