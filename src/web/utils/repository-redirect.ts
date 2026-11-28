import type { RouteLocationNormalized, RouteLocationRaw } from 'vue-router'

// Path prefix of the pages that need a Git repository.
const REVIEW_PATH_PREFIX = '/reviews'

/** True for the review list and a review page. */
export function isReviewPath(path: string): boolean {
  return (
    path === REVIEW_PATH_PREFIX || path.startsWith(`${REVIEW_PATH_PREFIX}/`)
  )
}

/**
 * Navigation guard result for the mode without a repository: reviews need
 * Git, so their pages go to the start page (ADR 0138).
 */
export function repositoryRedirect(
  available: boolean,
  to: Pick<RouteLocationNormalized, 'path'>
): true | RouteLocationRaw {
  return available || !isReviewPath(to.path) ? true : '/'
}
