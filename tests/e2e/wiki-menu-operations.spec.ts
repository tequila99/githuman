import { randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { operation } from '../web/fixtures/wiki-operation.ts'

const OPERATIONS_COUNT = 7

test('librarian rows form a separate list below their wiki item', async ({
  page,
  request
}) => {
  const suffix = randomUUID().slice(0, 8)
  const wikis: { id: string; name: string; revision: number }[] = []
  for (const prefix of ['Busy', 'Idle']) {
    const name = `${prefix}-${suffix}`
    const response = await request.post('/api/wiki', {
      data: { requestId: randomUUID(), name, language: 'en' }
    })
    expect(response.ok()).toBe(true)
    const { id, revision } = await response.json()
    wikis.push({ id, name, revision })
  }
  const [busy, idle] = wikis as [(typeof wikis)[0], (typeof wikis)[0]]

  // Real librarians need a model, so the browser gets prepared operations.
  let operations = Array.from({ length: OPERATIONS_COUNT }, (_, index) =>
    operation(`op-${index}`, {
      wikiIds: [busy.id],
      note: { storageId: 's', noteId: `n${index}`, path: `Note-${index}.md` }
    })
  )
  const cancelled: string[] = []
  await page.route('**/api/wiki/operations', route =>
    route.fulfill({ json: { operations } })
  )
  await page.route('**/api/wiki/operations/*', route => {
    const id = route.request().url().split('/').at(-1)
    return route.fulfill({ json: operations.find(item => item.id === id) })
  })
  await page.route('**/api/wiki/operations/*/transcript', route =>
    route.fulfill({ json: { entries: [] } })
  )
  await page.route('**/api/wiki/operations/*/cancel', route => {
    const id = route.request().url().split('/').at(-2) as string
    const found = operations.find(item => item.id === id)
    cancelled.push(id)
    operations = operations.filter(item => item.id !== id)
    return route.fulfill({ json: { ...found, state: 'cancelled' } })
  })

  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/#/wiki')
    await page
      .getByRole('button', { name: 'Expand', exact: true })
      .filter({ hasText: 'Wiki' })
      .click()
    const busyItem = page.locator('.q-item', { hasText: busy.name })
    const idleItem = page.locator('.q-item', { hasText: idle.name })
    const list = page.getByRole('list', {
      name: `Librarian work: ${busy.name}`
    })
    const rows = list.getByRole('listitem')
    await expect(rows).toHaveCount(OPERATIONS_COUNT)

    const busyBox = (await busyItem.boundingBox())!
    expect(busyBox.height).toBeCloseTo(
      (await idleItem.boundingBox())!.height,
      0
    )
    await expect(busyItem.locator('.wiki-operation-row')).toHaveCount(0)
    // Half a pixel allows subpixel rounding of the layout.
    expect((await list.boundingBox())!.y).toBeGreaterThan(
      busyBox.y + busyBox.height - 0.5
    )

    const loaded = page.waitForResponse('**/api/wiki/operations/*/transcript')
    await rows.first().locator('.wiki-operation-row__details').click()
    await loaded
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.text-negative')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    await rows
      .filter({ hasText: 'Note-3.md' })
      .getByRole('button', { name: /^Cancel:/ })
      .click()
    await page
      .getByRole('button', { name: 'Cancel operation', exact: true })
      .click()
    await expect(rows).toHaveCount(OPERATIONS_COUNT - 1)
    await expect(list.getByText('Note-3.md')).toHaveCount(0)
    expect(cancelled).toEqual(['op-3'])

    await busyItem.getByText(busy.name).click()
    await expect(page).toHaveURL(new RegExp(`/wiki/${busy.id}`))
  } finally {
    for (const wiki of wikis) {
      const response = await request.delete(`/api/wiki/${wiki.id}`, {
        params: { confirmName: wiki.name, expectedRevision: wiki.revision }
      })
      expect(response.ok()).toBe(true)
    }
  }
})
