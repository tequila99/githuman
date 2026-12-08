import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseWikiPage,
  repairWikiTitle
} from '../../../src/shared/wiki/page.ts'

const FRONT = [
  'type: concept',
  'tags: []',
  'created: 2026-12-01T10:00:00Z',
  'updated: 2026-12-02T10:00:00Z',
  'sources: []'
]

function untitled(body: string, front = FRONT) {
  return `---\n${front.join('\n')}\n---\n${body}`
}

test('repairWikiTitle takes the title from the first H1 outside code', () => {
  const text = untitled('```md\n# In code\n```\n\n# Real title ##\n\nText')
  const repaired = repairWikiTitle(text)
  assert.ok(repaired)
  const parsed = parseWikiPage(repaired)
  assert.deepEqual(parsed.errors, [])
  assert.equal(parsed.frontmatter?.title, 'Real title')
  assert.equal(parsed.frontmatter?.created, '2026-12-01T10:00:00Z')
  assert.equal(parsed.frontmatter?.updated, '2026-12-02T10:00:00Z')
})

test('repairWikiTitle refuses anything but a lone missing title', () => {
  assert.equal(repairWikiTitle(untitled('No heading')), null)
  assert.equal(repairWikiTitle(untitled('# T', FRONT.slice(1))), null)
  const valid = `---\ntitle: T\n${FRONT.join('\n')}\n---\n# T`
  assert.equal(repairWikiTitle(valid), null)
})

test('repairWikiTitle keeps every other byte, unknown keys included', () => {
  const text = untitled('# T\n', [...FRONT, 'extra: 1'])
  assert.equal(
    repairWikiTitle(text),
    `---\ntitle: "T"\n${FRONT.join('\n')}\nextra: 1\n---\n# T\n`
  )
})
