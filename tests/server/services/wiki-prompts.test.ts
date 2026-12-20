import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  answerIngestPrompt,
  ingestPrompt
} from '../../../src/server/services/wiki/wiki-prompts.ts'
import type { WikiOperationRow } from '../../../src/server/repositories/wiki-ingest.repo.ts'
import type { Wiki, WikiLanguage } from '../../../src/shared/wiki/types.ts'

const OPERATION = { id: 'op-1' } as WikiOperationRow

function wiki(language: WikiLanguage, instructions = ''): Wiki {
  return {
    id: 'wiki-1',
    name: 'Test',
    description: '',
    language,
    instructions,
    newPageLimit: 7,
    dirSlug: 'test',
    revision: 1,
    pageCount: 0,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z'
  }
}

test('ingestPrompt contains the page style block before the mistakes list', () => {
  const prompt = ingestPrompt(OPERATION, wiki('en'), 'note.md')
  const style = prompt.indexOf('Page style.')
  assert.ok(style > 0)
  assert.ok(style < prompt.indexOf('recurring mistakes'))
  assert.match(prompt, /Do not start the body with a "#" heading/)
  assert.match(prompt, /follow the user instructions\./)
})

test('ingestPrompt names the three sections in the wiki language', () => {
  const ru = ingestPrompt(OPERATION, wiki('ru'), 'note.md')
  assert.match(ru, /"## Ограничения" or "## Что это не решает"/)
  assert.match(ru, /"## Открытый вопрос"/)
  const en = ingestPrompt(OPERATION, wiki('en'), 'note.md')
  assert.match(en, /"## Limits" or "## What this does not solve"/)
  assert.match(en, /"## Open question"/)
})

test('ingestPrompt for an English wiki has no Cyrillic examples', () => {
  const en = ingestPrompt(OPERATION, wiki('en'), 'note.md')
  assert.doesNotMatch(en, /[\u0400-\u04FF]/)
  const ru = ingestPrompt(OPERATION, wiki('ru'), 'note.md')
  assert.match(ru, /автор считает/)
})

test('ingestPrompt keeps the See Also heading as a literal in both languages', () => {
  for (const language of ['ru', 'en'] as const) {
    const prompt = ingestPrompt(OPERATION, wiki(language), 'note.md')
    assert.match(prompt, /End the page with "## See Also"/)
  }
})

test('ingestPrompt keeps provenance, page limit and the mistakes list', () => {
  const prompt = ingestPrompt(OPERATION, wiki('en'), 'note.md')
  assert.match(prompt, /sources: \["raw\/note\.md"\]/)
  assert.match(prompt, /never number sources/)
  assert.match(prompt, /An existing source page keeps its sources unchanged/)
  assert.doesNotMatch(prompt, /slug or title/)
  assert.match(prompt, /at most 7 new pages/)
  assert.match(prompt, /recurring mistakes/)
  assert.match(
    prompt,
    /add the slug of the new source page to its sources; do not replace them/
  )
})

test('answerIngestPrompt has no page style block and keeps the question heading', () => {
  const prompt = answerIngestPrompt(OPERATION, wiki('en'), 'answer.md')
  assert.doesNotMatch(prompt, /Page style\./)
  assert.match(prompt, /"# <question>"/)
})
