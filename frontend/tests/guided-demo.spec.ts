import { createRequire } from 'node:module'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { screenshot } from './screenshot'

const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js')

async function audit(page: Page) {
  await page.addScriptTag({ path: axePath })
  const violations = await page.evaluate(async () => {
    const { axe } = window as typeof window & { axe: typeof import('axe-core') }
    return (await axe.run()).violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) }))
  })
  expect(violations).toEqual([])
}

async function ledger(page: Page, expected: Record<string, number>) {
  const read = () => page.locator('.guide-ledger > div').evaluateAll(entries => Object.fromEntries(entries.map(entry =>
    [entry.querySelector('dt')!.textContent, Number(entry.querySelector('dd')!.textContent)])))
  await expect.poll(read).toEqual(expected)
}

test('guided judge walkthrough runs a contested claim, cancellation and replacement in its own fixture', async ({ context, baseURL, page }) => {
  const external: string[] = []
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === new URL(baseURL!).origin) return route.continue()
    external.push(url.origin)
    return route.abort()
  })
  // Leave an open offer in the normal browser fixture to verify isolation.
  const normal = await context.newPage()
  await normal.goto('/')
  await normal.getByRole('button', { name: /^(Local fixtures|Try the demo without signing in)/ }).click()
  await normal.getByRole('radio', { name: /^Coordinator/ }).check()
  await normal.getByRole('button', { name: 'Open fixture' }).click()
  await normal.getByRole('checkbox', { name: 'Auto refresh' }).uncheck()
  await normal.getByRole('button', { name: 'Publish offer' }).click()
  await expect(normal.getByText('Version 1', { exact: true })).toBeVisible()
  await expect(normal.getByRole('link', { name: /Guided demo/ })).toHaveAttribute('target', '_blank')

  await page.setViewportSize({ width: 1440, height: 960 })
  await page.goto('/')
  await expect(page.getByRole('link', { name: /Try the guided demo/ })).toBeVisible()
  await screenshot(page, 'guide-entry-desktop.png')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('link', { name: /Try the guided demo/ })).toBeInViewport()
  await screenshot(page, 'guide-entry-mobile.png')
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.getByRole('link', { name: /Try the guided demo/ }).click()
  await expect(page.getByRole('heading', { name: 'Follow one blanket relay.' })).toBeVisible()
  await expect(page.getByText('Local synthetic fixture', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'A cold night. Too few blankets.' })).toBeVisible()
  await ledger(page, { 'Available stock': 16, 'Reserved stock': 0, 'In transit': 0, Delivered: 0 })
  await audit(page)
  await screenshot(page, 'guide-shortage-desktop.png')

  const action = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const roles = page.getByRole('group', { name: 'Sandbox role view' })
  await action('See the recommendation')
  await expect(page.locator('.guide-policy-priority')).toContainText('10')
  await expect(page.locator('.guide-policy-fcfs')).toContainText('0')
  await action('Publish delivery offer')
  await expect(page.locator('.guide-run-summary')).toContainText('Version 1')
  await ledger(page, { 'Available stock': 16, 'Reserved stock': 0, 'In transit': 0, Delivered: 0 })
  await roles.getByRole('button', { name: 'Volunteer 2' }).click()
  await expect(page.getByRole('heading', { name: 'Volunteer 2 view' })).toBeVisible()
  await expect(page.locator('.guide-board').getByText('Version 1', { exact: true })).toBeVisible()

  await action('Prepare competing claims')
  await expect(page.locator('.guide-claim')).toHaveCount(2)
  for (const item of await page.locator('.guide-claim').all()) await expect(item).toContainText('version 1')
  await action('Race both volunteers')
  await expect(page.getByText('Claim accepted', { exact: true })).toBeVisible()
  await expect(page.getByText('Claim rejected', { exact: true })).toBeVisible()
  await expect(page.getByText('409 ALREADY_CLAIMED', { exact: true })).toBeVisible()
  const winner = (await page.locator('.guide-claim-won .guide-claim-person strong').textContent())!
  const loser = (await page.locator('.guide-claim-lost .guide-claim-person strong').textContent())!
  expect(winner).not.toEqual(loser)
  await ledger(page, { 'Available stock': 6, 'Reserved stock': 10, 'In transit': 0, Delivered: 0 })
  await roles.getByRole('button', { name: loser }).click()
  await expect(page.locator('.guide-board')).toContainText('No offers are currently available')
  await expect(page.locator('.guide-board .run-card')).toHaveCount(0)
  await roles.getByRole('button', { name: winner }).click()
  await expect(page.locator('.guide-board')).toContainText('Version 2')
  await page.getByRole('link', { name: /View volunteer [12] board/ }).click()
  await expect(page).toHaveURL(/#guide-view-title$/)
  await page.getByRole('link', { name: 'Return to the guided step' }).click()
  await expect(page).toHaveURL(/#guide-stage-title$/)
  // Another judge in the same browser profile starts with a fresh key.
  const [secondGuide] = await Promise.all([
    normal.waitForEvent('popup'),
    normal.getByRole('link', { name: /Guided demo/ }).click(),
  ])
  await expect(secondGuide.getByRole('heading', { name: 'A cold night. Too few blankets.' })).toBeVisible()
  await ledger(secondGuide, { 'Available stock': 16, 'Reserved stock': 0, 'In transit': 0, Delivered: 0 })
  await secondGuide.getByRole('button', { name: 'Restart', exact: true }).click()
  await ledger(secondGuide, { 'Available stock': 16, 'Reserved stock': 0, 'In transit': 0, Delivered: 0 })
  await secondGuide.close()
  await ledger(page, { 'Available stock': 6, 'Reserved stock': 10, 'In transit': 0, Delivered: 0 })
  await screenshot(page, 'guide-race-desktop.png')
  for (const width of [820, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
    if (width === 820) await screenshot(page, 'guide-race-tablet.png')
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => scrollTo(0, 0))
  await audit(page)
  await screenshot(page, 'guide-race-mobile.png')
  await screenshot(page, 'guide-race-mobile-stage.png', '.guide-stage')
  await action('Cancel winning claim')
  await expect(page.getByText('Replacement ready', { exact: true })).toBeVisible()
  await expect(page.locator('.guide-restoration')).toContainText('Version 3')
  await ledger(page, { 'Available stock': 16, 'Reserved stock': 0, 'In transit': 0, Delivered: 0 })
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.evaluate(() => scrollTo(0, 0))
  await screenshot(page, 'guide-restoration-desktop.png')

  await action('Publish replacement')
  await expect(page.locator('.guide-run-summary')).toContainText('Version 1')
  await expect(page.getByRole('heading', { name: loser + ' view' })).toBeVisible()
  await action('Claim replacement')
  await expect(page.locator('.guide-run-summary')).toContainText('Version 2')
  await ledger(page, { 'Available stock': 6, 'Reserved stock': 10, 'In transit': 0, Delivered: 0 })
  await action('Confirm pickup')
  await expect(page.locator('.guide-run-summary')).toContainText('Version 3')
  await ledger(page, { 'Available stock': 6, 'Reserved stock': 0, 'In transit': 10, Delivered: 0 })
  await action('Confirm delivery')
  await expect(page.locator('.guide-final-result')).toContainText('10/10')
  await expect(page.locator('.guide-final-ledger')).toContainText('6 + 0 + 0 + 10 = 16')
  await expect(page.locator('.guide-final-ledger')).toContainText('20 + 0 + 10 = 30')
  await ledger(page, { 'Available stock': 6, 'Reserved stock': 0, 'In transit': 0, Delivered: 10 })
  await expect(page.locator('.guide-board').getByText('Version 3', { exact: true })).toBeVisible()
  await expect(page.locator('.guide-board').getByText('Version 4', { exact: true })).toBeVisible()
  await page.evaluate(() => scrollTo(0, 0))
  await screenshot(page, 'guide-impact-desktop.png')
  await page.setViewportSize({ width: 390, height: 844 })
  await audit(page)
  await screenshot(page, 'guide-impact-mobile.png')
  await screenshot(page, 'guide-impact-mobile-stage.png', '.guide-stage')

  await normal.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(normal.getByText('Version 1', { exact: true })).toBeVisible()
  await expect(normal.locator('.run-card')).toHaveCount(1)
  await action('Run the walkthrough again')
  await expect(page.getByRole('heading', { name: 'A cold night. Too few blankets.' })).toBeVisible()
  await ledger(page, { 'Available stock': 16, 'Reserved stock': 0, 'In transit': 0, Delivered: 0 })
  await expect(page.locator('.guide-board .run-card')).toHaveCount(0)
  await normal.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(normal.locator('.run-card')).toHaveCount(1)
  expect(external).toEqual([])
})
