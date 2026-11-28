import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isReviewPath, repositoryRedirect } from '@/utils/repository-redirect'

test('isReviewPath matches the review pages only', () => {
  assert.equal(isReviewPath('/reviews'), true)
  assert.equal(isReviewPath('/reviews/abc'), true)
  assert.equal(isReviewPath('/reviews-archive'), false)
  assert.equal(isReviewPath('/'), false)
})

test('repositoryRedirect sends review pages to the start page without a repository', () => {
  assert.equal(repositoryRedirect(true, { path: '/reviews/1' }), true)
  assert.equal(repositoryRedirect(false, { path: '/notes' }), true)
  assert.equal(repositoryRedirect(false, { path: '/reviews' }), '/')
  assert.equal(repositoryRedirect(false, { path: '/reviews/1' }), '/')
})
