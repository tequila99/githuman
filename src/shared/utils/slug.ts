// Russian letters use a simple scheme that keeps file and directory names readable.
const CYRILLIC: Readonly<Record<string, string>> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  і: 'i',
  ї: 'yi',
  є: 'ye',
  ґ: 'g'
}

/**
 * Lowercase ASCII slug of free text, at most `max` characters.
 * Returns an empty string when no letter or digit is left.
 */
export function slugify(text: string, max = Number.POSITIVE_INFINITY): string {
  const latin = Array.from(text.normalize('NFC').toLowerCase())
    .map(char => CYRILLIC[char] ?? char)
    .join('')
    // Decomposition removes accents from Latin letters.
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
  const slug = latin
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
  return slug.replace(/-+$/, '')
}

export interface UniqueSlugOptions {
  /** Maximum length of the result. */
  max?: number
  /** Used when the text leaves no letter or digit. */
  fallback?: string
}

/**
 * Returns a slug that is not in `taken`.
 * A collision adds -2, -3 and so on, and the result stays within `max`.
 */
export function uniqueSlug(
  text: string,
  taken: ReadonlySet<string>,
  { max = Number.POSITIVE_INFINITY, fallback = 'item' }: UniqueSlugOptions = {}
): string {
  const base = slugify(text, max) || fallback
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) {
    const suffix = `-${n}`
    const stem = base
      .slice(0, Math.max(0, max - suffix.length))
      .replace(/-+$/, '')
    const candidate = `${stem || fallback}${suffix}`
    if (!taken.has(candidate)) return candidate
  }
}
