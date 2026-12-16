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
/** Largest note text that one ingest operation may freeze, in UTF-8 bytes. */
export const WIKI_SOURCE_MAX_BYTES = WIKI_PAGE_MAX_BYTES
/** Chunk of a staged source that one read_source call returns. */
export const WIKI_SOURCE_CHUNK_BYTES = 64 * 1024
/** Largest page package that one commit may publish, in UTF-8 bytes. */
export const WIKI_DRAFT_MAX_BYTES = 16 * 1024 * 1024
/** Images that one ingest prompt may carry. */
export const WIKI_MAX_IMAGES = 10
/** Largest image file that the librarian receives, in bytes. */
export const WIKI_IMAGE_MAX_BYTES = 10 * 1024 * 1024
/** Total source image bytes that one ingest prompt may carry. */
export const WIKI_IMAGES_TOTAL_MAX_BYTES = 20 * 1024 * 1024
/** Live librarian sessions. This is not MAX_AGENT_SESSIONS. */
export const WIKI_MAX_LIBRARIANS = 5
/** Time after which a finished operation report is no longer readable. */
export const WIKI_REPORT_TTL_MS = 5 * 60 * 1000
/** Lines of log.md after which the server archives the log. */
export const WIKI_LOG_ROTATE_LINES = 500
/** Longest routing step of an automatic ingest. */
export const WIKI_ROUTE_TIMEOUT_MS = 5 * 60 * 1000
/** Longest ingest of one wiki after the lock is taken. */
export const WIKI_INGEST_TIMEOUT_MS = 20 * 60 * 1000
/** Longest wait for the user to confirm operation targets. */
export const WIKI_TARGETS_WAIT_MS = 10 * 60 * 1000
/** Longest wait for the user to choose a librarian. */
export const WIKI_CHOICE_WAIT_MS = 10 * 60 * 1000
/** Longest query after the librarian starts. */
export const WIKI_QUERY_TIMEOUT_MS = 15 * 60 * 1000
/** Largest question that a query accepts, in Unicode code points. */
export const WIKI_QUESTION_MAX = 16000
/** Largest answer body that a librarian can submit, in UTF-8 bytes. */
export const WIKI_ANSWER_MAX_BYTES = 240 * 1024
/** Citations that one answer may carry. */
export const WIKI_MAX_CITATIONS = 100
/** Time after completion when the answer can still be saved. */
export const WIKI_ANSWER_TTL_MS = WIKI_REPORT_TTL_MS
/** Retry window of a terminal query result on the agent bus. */
export const WIKI_QUERY_OUTBOX_RETRY_MS = 5 * 60 * 1000
/** Candidates that one folder scan returns. Each candidate costs one librarian session. */
export const WIKI_FOLDER_INGEST_MAX = 200
/** Notes folder for sources that a chat composes for an ingest (ADR 0157). */
export const WIKI_INBOX_FOLDER = 'Wiki inbox'
/** Longest title of a chat source, in Unicode code points. */
export const WIKI_SOURCE_TITLE_MAX = 120
/** Largest chat source Markdown, in Unicode code points. */
export const WIKI_SOURCE_MARKDOWN_MAX = 200000
/** Report characters that an operation result for a chat carries. */
export const WIKI_RESULT_REPORT_MAX = 8000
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
/**
 * Page types that become wiki graph nodes (ADR 0159). Sources, syntheses and
 * answers stay out of the graph together with their links.
 */
export const WIKI_GRAPH_PAGE_TYPES = [
  'entity',
  'concept'
] as const satisfies readonly (typeof WIKI_PAGE_TYPES)[number][]
/** Kinds of wiki graph nodes: the graph page types and the system index page. */
export const WIKI_GRAPH_NODE_KINDS = [
  ...WIKI_GRAPH_PAGE_TYPES,
  'index'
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

/** Kinds of a server-recorded edit in a lint report. */
export const WIKI_LINT_EDIT_KINDS = [
  'link_replaced',
  'see_also_added',
  'pages_merged',
  'link_rewritten',
  'title_restored',
  'index_rebuilt'
] as const
/** A lint package holds at most this many recorded edits, so no list is cut. */
export const WIKI_LINT_MAX_EDITS = 500
/** Size limit of the semantic text of a lint report. */
export const WIKI_LINT_REPORT_MAX_BYTES = 256 * 1024
/** A lint librarian must finish within this time after the wiki queue frees. */
export const WIKI_LINT_TIMEOUT_MS = 30 * 60 * 1000
