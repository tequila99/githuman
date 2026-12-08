import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parsePreviewTab,
  previewSourceKey
} from '@/utils/windows/preview-source'

const WIKI_ID = '11111111-1111-4111-8111-111111111111'

function tab(source: unknown, kind = 'markdown') {
  return {
    id: 't',
    kind,
    source,
    title: 'Snapshot',
    index: 0,
    fingerprint: 'f',
    scroll: { x: 0, y: 0 },
    scale: 1
  }
}

test('a saved wiki snapshot tab keeps only a valid locator', () => {
  const source = { type: 'wiki-snapshot', wikiId: WIKI_ID, file: 'a-b.md' }
  assert.deepEqual(parsePreviewTab(tab(source))?.source, source)
  for (const bad of [
    { ...source, wikiId: 'x' },
    { ...source, file: '../a.md' },
    { ...source, file: 'A.md' }
  ]) {
    assert.equal(parsePreviewTab(tab(bad)), null)
  }
  assert.equal(parsePreviewTab(tab(source, 'image')), null)
  assert.equal(
    previewSourceKey({
      type: 'wiki-snapshot',
      wikiId: WIKI_ID,
      file: 'a-b.md'
    }),
    JSON.stringify(['wiki-snapshot', WIKI_ID, 'a-b.md'])
  )
})
