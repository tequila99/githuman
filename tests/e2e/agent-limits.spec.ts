import { test, expect } from '@playwright/test'

test('limits and the context load follow the open chats', async ({
  request,
  page
}) => {
  const open = async (presetId: string) => {
    const { id } = await (
      await request.post('/api/agent/sessions', { data: { presetId } })
    ).json()
    const url = `/api/agent/sessions/${id}`
    const ready = () =>
      expect
        .poll(async () => (await (await request.get(url)).json()).status)
        .toBe('ready')
    await ready()
    return { url, ready }
  }
  const widget = page.getByRole('button', { name: 'Subscription limits' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(widget).toBeDisabled()

  const chats = [await open('claude')]
  try {
    // The open page gets the first answer through the event stream.
    await expect(widget).toBeEnabled()
    chats.push(await open('codex'))
    await expect(widget).toContainText('1')
    await widget.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Claude Code')
    await expect(dialog).toContainText('42% used')
    await expect(dialog).toContainText('99.5% used')
    await expect(dialog).not.toContainText('100% used')
    await expect(
      dialog.getByRole('progressbar', { name: 'Limit window 1' })
    ).toBeVisible()
    await expect(dialog).not.toContainText('64%')
    await expect(dialog).toContainText('Limit reached')
    expect(await (await request.get('/api/agent/limits')).text()).not.toContain(
      'e2e-secret-account'
    )
    await page.keyboard.press('Escape')

    const [chat, tokensOnly] = chats
    await request.post(`${tokensOnly.url}/prompt`, {
      data: { text: 'billing-usage' }
    })
    await tokensOnly.ready()
    await request.post(`${chat.url}/prompt`, { data: { text: 'cost:0.7' } })
    await chat.ready()
    for (const variant of [
      { theme: 'light', width: 1440, path: '/' },
      { theme: 'dark', width: 390, path: '/?uiPane=agent' }
    ] as const) {
      await page.setViewportSize({ width: variant.width, height: 900 })
      await page.emulateMedia({ colorScheme: variant.theme })
      await page.goto(`/#${variant.path}`)
      // A new page has only the session state and the buffered events.
      await page.reload()
      if (variant.width > 900) {
        const usage = page.getByRole('button', {
          name: 'Context load and response usage'
        })
        if (!(await usage.isVisible())) {
          await page.getByRole('button', { name: 'Agent' }).first().click()
        }
      }
      await page.getByRole('tab', { name: 'Claude Code' }).click()
      const usage = page.locator(
        'button[aria-label^="Context load and response usage"]:visible'
      )
      await expect(usage).toHaveAttribute('aria-label', /\(1%\)$/)
      await usage.click()
      const menu = page.locator('.q-menu')
      await expect(menu).toContainText('1,500 of 200,000 (1%)')
      await expect(menu).toContainText('Last response usage')
      await expect(menu).toContainText('$0.70')
      await page.keyboard.press('Escape')
      await page.getByRole('tab', { name: 'Codex' }).click()
      await expect(usage).toHaveAccessibleName(
        'Context load and response usage: No data'
      )
      await expect(usage).toHaveText('—')
      await expect(usage.getByRole('progressbar')).toHaveCount(0)
      await usage.click()
      await expect(menu).toContainText('Tokens: 60')
      await page.keyboard.press('Escape')
    }
  } finally {
    for (const { url } of chats) await request.delete(url)
  }
})
