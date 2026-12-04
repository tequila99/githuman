// Product limits of the MVP (ADR 0150). They are not model limits.
/** Wiki name length in Unicode code points. */
export const WIKI_NAME_MAX = 120
/** Wiki description length in Unicode code points. */
export const WIKI_DESCRIPTION_MAX = 2000
/** Librarian instructions length in Unicode code points. */
export const WIKI_INSTRUCTIONS_MAX = 16000
/** Maximum length of a page slug and of a wiki directory slug. */
export const WIKI_SLUG_MAX = 50
/** New pages that one write operation may create by default. */
export const WIKI_DEFAULT_NEW_PAGE_LIMIT = 8
/** Upper bound of the new page limit that the user can set. */
export const WIKI_NEW_PAGE_LIMIT_MAX = 100
/** Largest page or snapshot file that the server reads, in UTF-8 bytes. */
export const WIKI_PAGE_MAX_BYTES = 1024 * 1024
/** Largest page of a list or search result. */
export const WIKI_LIST_LIMIT_MAX = 100
/** Search query length in Unicode code points. */
export const WIKI_SEARCH_QUERY_MAX = 256
/** Body length below which a page can be a merge candidate, in code points. */
export const WIKI_SMALL_PAGE_CODEPOINTS = 300
/** Supported wiki languages. The language does not change after creation. */
export const WIKI_LANGUAGES = ['en', 'ru'] as const
/** Types of ordinary pages. */
export const WIKI_PAGE_TYPES = [
  'concept',
  'entity',
  'source',
  'synthesis',
  'answer'
] as const
/** Slugs of system pages. Log archives use the log-YYYY-MM-DD[-n] form. */
export const WIKI_RESERVED_SLUGS = ['index', 'log'] as const
/** Archive pages of the log. */
export const WIKI_LOG_ARCHIVE_PATTERN = /^log-\d{4}-\d{2}-\d{2}(?:-[1-9]\d*)?$/
/** Grammar of a page slug. */
export const WIKI_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** File names of snapshots inside raw/. */
export const WIKI_SNAPSHOT_FILE_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*\.md$/
/** Directory of note snapshots inside a wiki. */
export const WIKI_RAW_DIR = 'raw'
/** Metadata export of a wiki. The database stays the source of truth. */
export const WIKI_METADATA_FILE = '.githuman-wiki.json'
/** Structure check findings. The UI translates them by code. */
export const WIKI_FINDING_CODES = [
  'invalid_page',
  'broken_link',
  'orphan',
  'missing_provenance',
  'invalid_provenance',
  'raw_integrity',
  'date_order',
  'merge_candidate'
] as const
