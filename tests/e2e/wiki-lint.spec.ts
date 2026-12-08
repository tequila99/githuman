import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { test, expect } from '@playwright/test'

// A lint with a fake agent ends in a few seconds at most.
const LINT_TIMEOUT_MS = 30_000

// Written by `fixture-server.ts` after it seeds the throwaway repository.
const FIXTURE_PATH = join(tmpdir(), 'githuman-e2e-fixture.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  wikiRoot: string
}

function page(title: string, type: string, sources: string[], body: string) {
  return `---\ntitle: ${title}\ntype: ${type}\ntags: []\ncreated: 2026-12-01T10:00:00Z\nupdated: 2026-12-01T10:00:00Z\nsources: [${sources.join(', ')}]\n---\n${body}\n`
}

test('a structure check and a lint leave a report that survives a reload', async ({
  page: browser,
  request
}) => {
  const created = await request.post('/api/wiki', {
    data: { requestId: 'e2e-lint', name: 'Lint Wiki', language: 'en' }
  })
  expect(created.ok()).toBe(true)
  const wiki = (await created.json()) as { id: string; dirSlug: string }
  const dir = join(fixture.wikiRoot, wiki.dirSlug)
  writeFileSync(join(dir, 'raw', 'note.md'), 'Snapshot text\n')
  writeFileSync(
    join(dir, 'source-a.md'),
    page(
      'Source A',
      'source',
      ['raw/note.md'],
      'About [[topic]] and [[nowhere]].'
    )
  )
  writeFileSync(
    join(dir, 'topic.md'),
    page('Topic', 'concept', ['source-a'], 'A searchable zebra.')
  )
  await browser.goto(`/#/wiki/${wiki.id}`)

  // Before any check the report says so.
  await browser.getByRole('button', { name: 'Last check report' }).click()
  const empty = browser.getByRole('dialog')
  await expect(
    empty.getByText('No check has run for this wiki yet.')
  ).toBeVisible()
  await empty.getByRole('button', { name: 'Close' }).click()
  await expect(empty).toBeHidden()

  // A structure check stores the first report.
  await browser.getByRole('button', { name: 'Check structure' }).click()
  const check = browser.getByRole('dialog')
  await expect(check.getByText('Broken link')).toBeVisible()
  await check.getByRole('button', { name: 'Close' }).click()
  await expect(check).toBeHidden()
  await browser.getByRole('button', { name: 'Last check report' }).click()
  const structure = browser.getByRole('dialog')
  await expect(structure.getByText('Structure check')).toBeVisible()
  await expect(structure.getByText('Broken link')).toBeVisible()
  await expect(structure.getByTestId('lint-stale')).toBeHidden()
  await structure.getByRole('button', { name: 'Close' }).click()
  await expect(structure).toBeHidden()

  // A lint needs a librarian. The fake agent ends its turn without edits.
  await browser.getByRole('button', { name: 'Lint the wiki' }).click()
  const choice = browser.getByRole('dialog')
  await choice.getByLabel('Agent').click()
  await browser.getByRole('option', { name: /e2e-journal/ }).click()
  await choice.getByRole('button', { name: 'Librarian' }).click()
  await expect(browser.getByText('The lint finished')).toBeVisible({
    timeout: LINT_TIMEOUT_MS
  })

  const open = async () => {
    await browser.getByRole('button', { name: 'Last check report' }).click()
    const report = browser.getByRole('dialog')
    await expect(report.getByText('Full lint')).toBeVisible()
    await expect(report.getByText('No page changed')).toBeVisible()
    await expect(report.getByText(/The librarian sent no report/)).toBeVisible()
    await expect(report.getByText('Broken link')).toBeVisible()
    await report.getByRole('button', { name: 'Close' }).click()
    await expect(report).toBeHidden()
  }
  await browser.keyboard.press('Escape')
  await open()
  // The report is stored on the server, not in the page.
  await browser.reload()
  await open()
})
