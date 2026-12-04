import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { test, expect } from '@playwright/test'

// Written by `fixture-server.ts` after it seeds the throwaway repository.
const FIXTURE_PATH = join(tmpdir(), 'githuman-e2e-fixture.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  wikiRoot: string
}

function page(title: string, type: string, sources: string[], body: string) {
  return `---\ntitle: ${title}\ntype: ${type}\ntags: []\ncreated: 2026-12-01T10:00:00Z\nupdated: 2026-12-01T10:00:00Z\nsources: [${sources.join(', ')}]\n---\n${body}\n`
}

test('a wiki is created, shows external pages with links and search, and is deleted by name', async ({
  page: browser
}) => {
  await browser.goto('/#/wiki')
  await browser.getByRole('button', { name: 'New wiki' }).first().click()
  const create = browser.getByRole('dialog')
  await create.getByLabel('Name').fill('E2E Wiki')
  await create.getByLabel('English').check()
  await create.getByRole('button', { name: 'Create' }).click()
  await expect(browser.getByRole('heading', { name: 'Index' })).toBeVisible()

  // External pages appear through the watcher, like a page saved by Obsidian.
  const dir = join(fixture.wikiRoot, 'e2e-wiki')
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
  await expect(
    browser.getByRole('button', { name: 'Topic', exact: true })
  ).toBeVisible({ timeout: 15_000 })

  await browser.getByRole('button', { name: 'Source A', exact: true }).click()
  await expect(browser.getByRole('heading', { name: 'Source A' })).toBeVisible()
  await expect(
    browser.locator('a.wiki-link--broken', { hasText: 'nowhere' })
  ).toBeVisible()
  await browser.locator('a.wiki-link', { hasText: 'topic' }).click()
  await expect(browser.getByRole('heading', { name: 'Topic' })).toBeVisible()
  await expect(browser.getByRole('link', { name: 'Source A' })).toBeVisible()

  await browser.getByPlaceholder('Search pages').fill('zebra')
  await expect(browser.getByText('A searchable zebra.')).toBeVisible()
  await browser.getByPlaceholder('Search pages').fill('')

  await browser.getByRole('button', { name: 'Check structure' }).click()
  const check = browser.getByRole('dialog')
  await expect(check.getByText('Broken link')).toBeVisible()
  await expect(check.getByText('The index was rebuilt.')).toBeVisible()
  await check.getByRole('button', { name: 'Close' }).click()

  await browser.getByRole('button', { name: 'Wiki settings' }).click()
  await browser
    .getByRole('dialog')
    .getByRole('button', { name: 'Delete wiki' })
    .click()
  // The settings dialog can still be closing; the hint names the delete dialog.
  const remove = browser
    .getByRole('dialog')
    .filter({ hasText: 'Type the wiki name to confirm' })
  const submit = remove.getByRole('button', { name: 'Delete wiki' })
  await remove.getByLabel('Wiki name').fill('E2E')
  await expect(submit).toBeDisabled()
  await remove.getByLabel('Wiki name').fill('E2E Wiki')
  await submit.click()
  await expect(
    browser.getByText('No wikis yet. Create the first one.')
  ).toBeVisible()
})
