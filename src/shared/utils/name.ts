/** Trims the name and converts it to NFC, the form the server stores for display. */
export function normalizeName(name: string): string {
  return name.trim().normalize('NFC')
}

/**
 * The key that decides if two names are the same. SQLite `COLLATE NOCASE`
 * folds only ASCII letters, so the case is folded here, not in the database.
 */
export function nameKey(name: string): string {
  return normalizeName(name).toLowerCase()
}
