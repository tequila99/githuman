import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  citationLink,
  findCitation
} from '../../../src/web/utils/wiki-citation-link.ts'

const FIRST = { wikiId: 'w1', slug: 'index' }
const SECOND = { wikiId: 'w2', slug: 'index' }
const href = (item: { wikiId: string; slug: string }, hash: string) =>
  `/wiki/${item.wikiId}/${item.slug}${hash}`

test('a bare slug names the one wiki that cites it', () => {
  assert.equal(
    findCitation([FIRST, { wikiId: 'w2', slug: 'a' }], 'index'),
    FIRST
  )
})

test('one page cited twice is still one target', () => {
  assert.equal(findCitation([FIRST, { ...FIRST }], 'index'), FIRST)
})

test('a slug cited in two wikis is ambiguous without the wiki id', () => {
  assert.equal(findCitation([FIRST, SECOND], 'index'), null)
  assert.equal(findCitation([FIRST, SECOND], 'w2/index'), SECOND)
})

test('an uncited target never resolves', () => {
  assert.equal(findCitation([FIRST], 'other'), null)
  assert.equal(findCitation([FIRST], 'w2/index'), null)
})

test('the link carries the heading as a hash', () => {
  assert.deepEqual(citationLink([FIRST], 'index', 'A b', href), {
    href: '/wiki/w1/index#A%20b',
    resolved: true
  })
  assert.deepEqual(citationLink([FIRST], 'missing', null, href), {
    href: '#',
    resolved: false
  })
})
