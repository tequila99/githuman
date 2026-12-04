import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isSystemSlug,
  isValidSlug,
  slugify,
  uniqueSlug
} from '../../../src/shared/wiki/slug.ts'
import { parseWikiLinks } from '../../../src/shared/wiki/links.ts'
import { parseWikiPage, plainWikiText } from '../../../src/shared/wiki/page.ts'
import { WIKI_SLUG_MAX } from '../../../src/shared/wiki/constants.ts'

test('slugify transliterates Cyrillic and drops emoji and punctuation', () => {
  assert.equal(slugify('Моя Вики: Щука и ёж'), 'moya-viki-schuka-i-ezh')
  assert.equal(slugify('Café Déjà vu'), 'cafe-deja-vu')
  assert.equal(slugify('🚀🎉'), '')
  assert.equal(slugify('--A  b--'), 'a-b')
})

test('uniqueSlug uses wiki for an empty result and numbered suffixes within the limit', () => {
  assert.equal(uniqueSlug('🚀', new Set()), 'wiki')
  assert.equal(uniqueSlug('🚀', new Set(['wiki'])), 'wiki-2')
  assert.equal(uniqueSlug('Тест', new Set(['test', 'test-2'])), 'test-3')
  const long = 'a'.repeat(80)
  const first = uniqueSlug(long, new Set())
  assert.equal(first.length, WIKI_SLUG_MAX)
  const second = uniqueSlug(long, new Set([first]))
  assert.equal(second.length, WIKI_SLUG_MAX)
  assert.ok(second.endsWith('-2'))
})

test('slug validation and reserved system slugs', () => {
  assert.ok(isValidSlug('a-b-1'))
  assert.ok(!isValidSlug('A-b'))
  assert.ok(!isValidSlug('a--b'))
  assert.ok(!isValidSlug('-a'))
  assert.ok(!isValidSlug('a'.repeat(WIKI_SLUG_MAX + 1)))
  assert.ok(isSystemSlug('index'))
  assert.ok(isSystemSlug('log'))
  assert.ok(isSystemSlug('log-2026-12-04'))
  assert.ok(isSystemSlug('log-2026-12-04-2'))
  assert.ok(!isSystemSlug('logs'))
})

test('parseWikiLinks reads every form and skips code and escapes', () => {
  const text = [
    'See [[alpha]], [[beta|Beta page]] and [[gamma#Part one]].',
    'Also [[delta#h|label]].',
    'Inline `[[code]]` and ``a [[x]] ` b`` and \\[[escaped]].',
    '```md',
    '[[fenced]]',
    '```',
    '~~~~',
    '[[tilde]]',
    '~~~',
    'still fenced [[no]]',
    '~~~~',
    'after [[omega]]'
  ].join('\n')
  const links = parseWikiLinks(text)
  assert.deepEqual(
    links.map(link => [link.target, link.heading, link.label]),
    [
      ['alpha', null, null],
      ['beta', null, 'Beta page'],
      ['gamma', 'Part one', null],
      ['delta', 'h', 'label'],
      ['omega', null, null]
    ]
  )
  const first = links[0]
  assert.equal(text.slice(first.start, first.end), '[[alpha]]')
})

test('parseWikiPage validates the frontmatter of ordinary pages', () => {
  const good = [
    '---',
    'title: Alpha',
    'type: concept',
    'tags: [x, x, y]',
    'created: 2026-12-01T10:00:00Z',
    'updated: 2026-12-02T10:00:00.000Z',
    'sources: [src-a]',
    'extra: !!js/function "function () {}"',
    '---',
    'Body [[beta]]'
  ].join('\n')
  const parsed = parseWikiPage(good)
  assert.deepEqual(parsed.errors, [])
  assert.deepEqual(parsed.frontmatter?.tags, ['x', 'y'])
  assert.equal(parsed.body, 'Body [[beta]]')

  const bad = parseWikiPage(
    '---\ntitle: ""\ntype: note\ncreated: 2026-12-01\nupdated: 2026-12-01T10:00:00+03:00\nsources: [1]\n---\nText'
  )
  assert.equal(bad.frontmatter, null)
  assert.equal(bad.body, 'Text')
  assert.equal(bad.errors.length, 5)

  assert.deepEqual(parseWikiPage('---\nnot: [closed\n---\n').frontmatter, null)
  const system = parseWikiPage('# Index\n\n- [[a]]', true)
  assert.deepEqual(system.errors, [])
  assert.equal(system.frontmatter, null)
})

test('plainWikiText removes markup and keeps link labels', () => {
  assert.equal(
    plainWikiText(
      '# Title\n\nSee [[a|Alpha]] and [b](http://x).\n\n```\ncode\n```\nEnd'
    ),
    'Title See Alpha and b. End'
  )
})
