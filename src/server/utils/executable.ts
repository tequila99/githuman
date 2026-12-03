import { accessSync, constants, statSync } from 'node:fs'
import { delimiter, isAbsolute, resolve } from 'node:path'

export function resolveOnPath(
  binary: string,
  pathEnv: string | undefined = process.env.PATH
): string | undefined {
  const candidates = isAbsolute(binary)
    ? [binary]
    : (pathEnv ?? '')
        .split(delimiter)
        // Only absolute PATH entries are trusted: a relative entry resolves
        // against the server cwd and could point into the reviewed repository.
        .filter(dir => dir !== '' && isAbsolute(dir))
        .map(dir => resolve(dir, binary))
  for (const candidate of candidates) {
    try {
      accessSync(candidate, constants.X_OK)
      if (statSync(candidate).isFile()) return candidate
    } catch {
      // Continue when a candidate is missing or cannot be executed.
    }
  }
  return undefined
}

export function isOnPath(
  binary: string,
  pathEnv: string | undefined = process.env.PATH
): boolean {
  return resolveOnPath(binary, pathEnv) !== undefined
}
