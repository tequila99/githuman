/** Trims the name and converts it to NFC, the form that the server stores for display. */
export function normalizeTemplateName(name: string): string {
  return name.trim().normalize('NFC')
}

/**
 * The key that decides if two names are the same. SQLite `COLLATE NOCASE`
 * changes only ASCII letters, so the case is folded here, not in the database.
 */
export function templateNameKey(name: string): string {
  return normalizeTemplateName(name).toLowerCase()
}
