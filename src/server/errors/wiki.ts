import createError from '@fastify/error'

export const WikiNotFoundError = createError<[message?: string]>(
  'GHT_WIKI_NOT_FOUND',
  '%s',
  404
)
export const WikiPageNotFoundError = createError<[message?: string]>(
  'GHT_WIKI_PAGE_NOT_FOUND',
  '%s',
  404
)
export const WikiConflictError = createError<[message?: string]>(
  'GHT_WIKI_CONFLICT',
  '%s',
  409
)
export const WikiInputError = createError<[message?: string]>(
  'GHT_WIKI_INPUT',
  '%s',
  400
)
export const WikiRootLockedError = createError<[message?: string]>(
  'GHT_WIKI_ROOT_LOCKED',
  '%s',
  423
)
export const WikiUnsafePathError = createError<[message?: string]>(
  'GHT_WIKI_UNSAFE_PATH',
  '%s',
  400
)
export const WikiSearchUnavailableError = createError(
  'GHT_WIKI_SEARCH_UNAVAILABLE',
  'Full-text search is unavailable: this SQLite build has no FTS5.',
  503
)
