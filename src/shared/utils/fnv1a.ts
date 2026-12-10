// Preserve the existing code-unit fingerprint algorithm.
const OFFSET = 2166136261
// Mix each UTF-16 code unit into an unsigned 32-bit hash.
const PRIME = 16777619

export function fnv1a(text: string): number {
  let hash = OFFSET
  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), PRIME)
  }
  return hash >>> 0
}
