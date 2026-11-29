export function validNoteEntryName(value: string): boolean {
  const name = value.trim()
  return (
    Boolean(name) &&
    name.length <= 255 &&
    !/[/\\\0]/.test(name) &&
    !name.startsWith('.')
  )
}

/**
 * Adds a number to the base name until no entry in the folder has that path.
 * The comparison ignores case because the notes root can be on a case-insensitive file system.
 * Returns an empty string when a candidate name is not valid, for example when it is too long.
 */
export function freeNoteName(
  base: string,
  parent: string,
  paths: Iterable<string>
): string {
  const taken = new Set([...paths].map(path => path.toLowerCase()))
  for (let index = 1; ; index++) {
    const name = index === 1 ? base : `${base} ${index}`
    if (!validNoteEntryName(name)) return ''
    if (!taken.has(noteCreationPath(parent, name, false).toLowerCase())) {
      return name
    }
  }
}

export function noteCreationPath(
  parent: string,
  value: string,
  folder: boolean
): string {
  if (!validNoteEntryName(value)) throw new Error('Invalid entry name')
  const name = value.trim()
  const filename = folder || /\.md$/i.test(name) ? name : name + '.md'
  return [parent, filename].filter(Boolean).join('/')
}
