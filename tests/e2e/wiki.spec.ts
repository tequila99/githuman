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
  // The test uses the wiki group of the main menu, so the menu must be pinned.
  await browser.setViewportSize({ width: 1440, height: 900 })
  await browser.goto('/#/wiki')
  await browser.getByRole('button', { name: 'New wiki' }).first().click()
  const create = browser.getByRole('dialog')
  await create.getByLabel('Name').fill('E2E Wiki')
  await create.getByLabel('Language', { exact: true }).click()
  await browser.getByRole('option', { name: 'English', exact: true }).click()
  await create.getByRole('button', { name: 'Create' }).click()
  await expect(browser.locator('.wiki-folder__path')).toHaveText('E2E Wiki')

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
    browser.locator('.wiki-tree__label').getByText('Topic', { exact: true })
  ).toBeVisible({ timeout: 15_000 })

  await browser
    .locator('.wiki-tree__label')
    .getByText('Source A', { exact: true })
    .click()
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

  await browser
    .locator('.wiki-tree__label')
    .getByText('E2E Wiki', { exact: true })
    .click()
  await browser.getByRole('button', { name: 'Check structure' }).click()
  const check = browser.getByRole('dialog')
  await expect(check.getByText('Broken link')).toBeVisible()
  await expect(check.getByText('The index was rebuilt.')).toBeVisible()
  await check.getByRole('button', { name: 'Close' }).click()

  await browser
    .getByRole('button', { name: 'Expand', exact: true })
    .filter({ hasText: 'Wiki' })
    .click()
  await browser
    .getByRole('button', { name: 'Delete wiki E2E Wiki', exact: true })
    .click()
  const remove = browser
    .getByRole('dialog')
    .filter({ hasText: 'Type the wiki name to confirm' })
  const submit = remove.getByRole('button', { name: 'Delete wiki' })
  await remove.getByLabel('Wiki name').fill('E2E')
  await expect(submit).toBeDisabled()
  await remove.getByLabel('Wiki name').fill('E2E Wiki')
  await submit.click()
  await expect(
    browser.locator('.wiki-tree__label').getByText('E2E Wiki', { exact: true })
  ).toHaveCount(0)
  await expect(browser.getByRole('dialog')).toBeHidden()
})
