import { safeHttpUrl } from './url-policy.ts'
// Bound inline image memory and wire size.
export const A2UI_MAX_DATA_URL_BYTES = 24 * 1024
export function classifyImage(
  value: unknown
): { kind: 'inline' | 'external'; url: string; domain?: string } | null {
  if (typeof value !== 'string') return null
  const url = safeHttpUrl(value)
  if (url) return { kind: 'external', url, domain: new URL(url).host }
  if (
    /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]*={0,2}$/i.test(
      value
    ) &&
    new TextEncoder().encode(value).length <= A2UI_MAX_DATA_URL_BYTES
  ) {
    return { kind: 'inline', url: value }
  }
  return null
}
