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
export const WikiOperationNotFoundError = createError<[message?: string]>(
  'GHT_WIKI_OPERATION_NOT_FOUND',
  '%s',
  404
)
/** No active wiki is available for a query. */
export const WikiNoWikisError = createError<[]>(
  'GHT_WIKI_NO_WIKIS',
  'There are no active wikis to query.',
  400
)
/** The answer is past its save deadline. */
export const WikiAnswerExpiredError = createError<[message?: string]>(
  'GHT_WIKI_ANSWER_EXPIRED',
  '%s',
  410
)
/** A failed publish left files that differ from the intent. Writes are blocked. */
export const WikiRecoveryRequiredError = createError<[message?: string]>(
  'GHT_WIKI_RECOVERY_REQUIRED',
  '%s',
  503
)
