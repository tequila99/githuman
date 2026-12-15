import { safeHttpUrl } from './url-policy.ts'
// Bound inline image memory and wire size.
export const A2UI_MAX_DATA_URL_BYTES = 24 * 1024
export type MediaSource =
  | { kind: 'inline'; url: string }
  | { kind: 'external'; url: string; domain: string }

function inlineDataUrl(
  value: string,
  type: 'image' | 'audio' | 'video'
): string | null {
  // Data URLs share the size bound of images: they live in surface state.
  const match = value.match(
    new RegExp(`^data:${type}/[a-z0-9.+-]+;base64,([A-Za-z0-9+/]*={0,2})$`, 'i')
  )
  if (!match) return null
  if (new TextEncoder().encode(value).length > A2UI_MAX_DATA_URL_BYTES) {
    return null
  }
  return match[1] !== '' ? value : null
}

function classifyMedia(
  value: unknown,
  type: 'image' | 'audio' | 'video'
): MediaSource | null {
  if (typeof value !== 'string') return null
  const url = safeHttpUrl(value)
  if (url) return { kind: 'external', url, domain: new URL(url).host }
  const inline = inlineDataUrl(value, type)
  return inline ? { kind: 'inline', url: inline } : null
}

export function classifyImage(value: unknown): MediaSource | null {
  // Keep the historic stricter image mime list; other media stay generic.
  if (typeof value === 'string') {
    if (
      /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]*={0,2}$/i.test(
        value
      ) &&
      new TextEncoder().encode(value).length <= A2UI_MAX_DATA_URL_BYTES
    ) {
      return { kind: 'inline', url: value }
    }
  }
  return classifyMedia(value, 'image')
}

export function classifyAudio(value: unknown): MediaSource | null {
  return classifyMedia(value, 'audio')
}

export function classifyVideo(value: unknown): MediaSource | null {
  return classifyMedia(value, 'video')
}
