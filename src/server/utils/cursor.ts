import { isRecord } from '../../shared/utils/guards.ts'

/** Encodes a cursor payload as an opaque base64url JSON token. */
export function encodeCursor(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

/**
 * Decodes an opaque cursor token. Returns null when the token is not a
 * base64url-encoded JSON object, so callers can keep their own error wording.
 */
export function decodeCursor(value: string): Record<string, unknown> | null {
  try {
    const data: unknown = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8')
    )
    return isRecord(data) ? data : null
  } catch {
    return null
  }
}
