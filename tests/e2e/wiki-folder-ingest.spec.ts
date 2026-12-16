import { randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'

for (const [surface, width, theme] of [
  ['notes-tree-header', 1440, 'light'],
  ['notes-folder-item', 390, 'dark']
] as const) {
  test(`folder ingest from ${surface} in ${theme} mode`, async ({
    page,
    request
  }) => {
    const folder = 'Folder-' + randomUUID()
    const name = 'Wiki-' + randomUUID()
    expect(
      (await request.post('/api/notes/folder', { data: { path: folder } })).ok()
    ).toBe(true)
    expect(
      (
        await request.post('/api/wiki', {
          data: { requestId: randomUUID(), name, language: 'en' }
        })
      ).ok()
    ).toBe(true)
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ colorScheme: theme })
    await page.goto('/#/notes?folder=&uiPane=content')
    const item = page.locator(`.${surface}[data-note-path="${folder}"]`)
    async function open() {
      await item.click({ button: 'right' })
      await page.getByText('Add to wiki', { exact: true }).click()
      const dialog = page.getByRole('dialog')
      const start = dialog.getByRole('button', {
        name: 'Add to wiki',
        exact: true
      })
      await expect(start).toBeDisabled()
      await dialog.getByRole('combobox', { name: 'Wiki', exact: true }).click()
      await page.getByRole('option', { name, exact: true }).click()
      await dialog.getByRole('combobox', { name: 'Agent', exact: true }).click()
      await page.getByRole('option', { name: /e2e-journal/i }).click()
      await start.click()
      return dialog
    }
    await expect(await open()).toBeHidden()
    await expect(page.getByText('This folder contains no notes')).toBeVisible()
    for (const path of ['First.md', 'sub/Second.md']) {
      expect(
        (
          await request.post('/api/notes/document', {
            data: { path: folder + '/' + path, text: '# Note' }
          })
        ).ok()
      ).toBe(true)
    }
    const dialog = await open()
    await expect(
      dialog.getByText('Notes to add to the wiki: 2 of 2.')
    ).toBeVisible()
    await dialog.getByRole('button', { name: 'Add (2)', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(
      page.getByText('Operations created: 2. Rejected: 0. Unconfirmed: 0.')
    ).toBeVisible()
    await page.reload()
    const list = await request.get('/api/wiki/operations')
    const { operations } = await list.json()
    expect(
      operations.filter((op: { note?: { path: string } }) =>
        op.note?.path.startsWith(folder + '/')
      )
    ).toHaveLength(2)
  })
}
