import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test('response usage survives closing the chat in both journals', async ({
  request,
  page
}) => {
  const task = await (
    await request.post('/api/tasks', {
      data: {
        requestId: randomUUID(),
        input: { title: 'Usage', state: 'open' }
      }
    })
  ).json()
  const { id } = await (
    await request.post('/api/agent/sessions', {
      data: { presetId: 'e2e-journal' }
    })
  ).json()
  const url = `/api/agent/sessions/${id}`
  const ready = () =>
    expect
      .poll(async () => (await (await request.get(url)).json()).status)
      .toBe('ready')
  try {
    await ready()
    const assigned = await request.patch(`/api/tasks/sessions/${id}`, {
      data: { requestId: randomUUID(), expectedVersion: 0, taskIds: [task.id] }
    })
    expect(assigned.ok()).toBe(true)
    for (const text of ['cost:0.1', 'cost:0.3:bad-quota']) {
      const response = await request.post(`${url}/prompt`, { data: { text } })
      expect(response.status()).toBe(202)
      await ready()
    }
  } finally {
    await request.delete(url)
  }
  for (const variant of [
    { theme: 'light', width: 1440, path: '/#/journal' },
    {
      theme: 'dark',
      width: 390,
      path: `/#/tasks/${task.id}?storeId=${task.storeId}&tab=journal&uiPane=content`
    }
  ] as const) {
    await page.setViewportSize({ width: variant.width, height: 900 })
    await page.emulateMedia({ colorScheme: variant.theme })
    await page.goto(variant.path)
    const usage = page.getByRole('dialog').locator('.journal-usage')
    await page.getByText('cost:0.1', { exact: true }).click()
    await expect(usage).toContainText('Model m1')
    await expect(usage).toContainText('Reasoning: 0')
    await page.keyboard.press('Escape')
    await page.getByText('cost:0.3:bad-quota', { exact: true }).click()
    await expect(usage).toContainText('Tokens: 60')
    await expect(usage).toContainText('Tokens by model: No data')
    await expect(usage).toContainText('Equivalent cost at API prices: $0.20')
    await expect(usage).toContainText('Session total at API prices: $0.30')
    await expect(usage).toContainText('Context: 1,500 of 200,000 (1%)')
    expect(
      await usage.evaluate(el => el.scrollWidth <= el.clientWidth + 1)
    ).toBe(true)
    await page.keyboard.press('Escape')
  }
})
