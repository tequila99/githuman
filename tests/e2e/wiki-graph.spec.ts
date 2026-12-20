import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { test, expect } from '@playwright/test'

// Written by `fixture-server.ts` after it seeds the throwaway repository.
const FIXTURE_PATH = join(tmpdir(), 'githuman-e2e-fixture.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  wikiRoot: string
}

function page(title: string, type: string, body: string) {
  return `---\ntitle: ${title}\ntype: ${type}\ntags: []\ncreated: 2026-12-01T10:00:00Z\nupdated: 2026-12-01T10:00:00Z\nsources: []\n---\n${body}\n`
}

test('the graph toggle shows the graph, survives an article and Back, and turns off to the last article', async ({
  page: browser
}) => {
  await browser.setViewportSize({ width: 1440, height: 900 })
  await browser.goto('/#/wiki')
  await browser.getByRole('button', { name: 'New wiki' }).first().click()
  const create = browser.getByRole('dialog')
  await create.getByLabel('Name').fill('E2E Graph Wiki')
  await create.getByLabel('Language', { exact: true }).click()
  await browser.getByRole('option', { name: 'English', exact: true }).click()
  await create.getByRole('button', { name: 'Create' }).click()
  await expect(browser.locator('.wiki-folder__path')).toHaveText(
    'E2E Graph Wiki'
  )

  const dir = join(fixture.wikiRoot, 'e2e-graph-wiki')
  writeFileSync(
    join(dir, 'alpha.md'),
    page('Alpha', 'entity', 'Links to [[beta]].')
  )
  writeFileSync(
    join(dir, 'beta.md'),
    page('Beta', 'concept', 'Links to [[alpha]].')
  )
  const tree = browser.locator('.wiki-tree__label')
  await expect(tree.getByText('Beta', { exact: true })).toBeVisible({
    timeout: 15_000
  })

  const toggle = browser.getByTestId('wiki-graph-toggle')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(browser.locator('[data-graph-canvas]')).toBeVisible()

  const zoomValue = browser.getByRole('status', { name: 'Zoom' })
  const zoomIn = browser.getByRole('button', { name: 'Zoom in' })
  const zoomOut = browser.getByRole('button', { name: 'Zoom out' })
  const zoomReset = browser.getByRole('button', {
    name: 'Reset the zoom to 100%'
  })
  // The initial scale comes from fitting the graph, so start from 100%.
  if (await zoomReset.isEnabled()) await zoomReset.click()
  await expect(zoomValue).toHaveText('100%')
  await expect(zoomReset).toBeDisabled()
  await zoomIn.click()
  await zoomIn.click()
  await expect(zoomValue).toHaveText('225%')
  await zoomOut.click()
  await expect(zoomValue).toHaveText('150%')
  await expect(zoomReset).toBeEnabled()
  await zoomReset.click()
  await expect(zoomValue).toHaveText('100%')
  await expect(zoomReset).toBeDisabled()
  // 1.5^5 is about 759%, so the sixth click reaches the 800% limit.
  for (let i = 0; i < 6; i++) await zoomIn.click()
  await expect(zoomIn).toBeDisabled()
  await expect(zoomValue).toHaveText('800%')
  await zoomReset.click()
  await expect(zoomValue).toHaveText('100%')

  await tree.getByText('Alpha', { exact: true }).click()
  await expect(browser.getByRole('heading', { name: 'Alpha' })).toBeVisible()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')

  await browser.goBack()
  await expect(browser.locator('[data-graph-canvas]')).toBeVisible()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(browser.getByRole('heading', { name: 'Alpha' })).toBeVisible()

  await tree.getByText('E2E Graph Wiki', { exact: true }).click()
  await browser
    .getByRole('button', { name: 'Expand', exact: true })
    .filter({ hasText: 'Wiki' })
    .click()
  await browser
    .getByRole('button', { name: 'Delete wiki E2E Graph Wiki', exact: true })
    .click()
  const remove = browser
    .getByRole('dialog')
    .filter({ hasText: 'Type the wiki name to confirm' })
  await remove.getByLabel('Wiki name').fill('E2E Graph Wiki')
  await remove.getByRole('button', { name: 'Delete wiki' }).click()
  await expect(browser.getByRole('dialog')).toBeHidden()
})
