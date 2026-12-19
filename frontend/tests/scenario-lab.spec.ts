import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { screenshot } from './screenshot'

const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js')

test('Scenario Lab experiments remain offline and do not modify the fixture', async ({ page, context, baseURL }) => {
  const external: string[] = []
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === new URL(baseURL!).origin) return route.continue()
    external.push(new URL(route.request().url()).origin)
    return route.abort()
  })
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.goto('/')
  await page.getByRole('link', { name: /Explore Scenario Lab/ }).click()
  await expect(page.getByRole('heading', { name: 'Scenario Lab' })).toBeVisible()
  await expect(page.getByText('Synthetic · offline')).toBeVisible()
  const next = page.getByRole('button', { name: 'Next scenario' })
  const picker = page.locator('#lab-case')
  if (await next.isEnabled()) {
    const previousId = await picker.inputValue()
    await next.click()
    await expect(picker).not.toHaveValue(previousId)
    await page.getByRole('button', { name: 'Previous scenario' }).click()
    await expect(picker).toHaveValue(previousId)
  }
  await page.getByLabel('Conditions', { exact: true }).selectOption('scripted')
  await expect(page.locator('.lab-event')).toBeVisible()
  await page.getByRole('button', { name: 'First come, first served', exact: true }).click()
  await expect(page.locator('.lab-network-key')).toContainText('First come, first served')
  await page.getByRole('button', { name: 'Restore original conditions' }).click()
  await expect(page.getByLabel('Conditions', { exact: true })).toHaveValue('baseline')
  const route = page.locator('.lab-route-grid button').filter({ hasNotText: 'Closed' }).first()
  if (await route.count()) {
    await route.click()
    await page.getByRole('button', { name: 'Close road' }).click()
    await expect(page.locator('.lab-route-detail')).toContainText('Road closed')
    await page.getByRole('button', { name: 'Restore original conditions' }).click()
    await expect(page.locator('.lab-route-detail')).not.toContainText('Road closed')
  }
  await page.addScriptTag({ path: axePath })
  const violations = await page.evaluate(async () => {
    const { axe } = window as typeof window & { axe: typeof import('axe-core') }
    return (await axe.run()).violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) }))
  })
  expect(violations).toEqual([])
  await page.evaluate(() => scrollTo(0, 0))
  await screenshot(page, 'scenario-lab-desktop.png')
  await screenshot(page, 'scenario-lab-network.png', '.lab-command')
  await page.getByRole('button', { name: 'Disrupted', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Disrupted', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await screenshot(page, 'scenario-lab-benchmark.png', '.lab-benchmark')
  await page.getByRole('button', { name: 'Request order', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Across \d+ order trials/ })).toBeVisible()
  await screenshot(page, 'scenario-lab-sensitivity.png', '.lab-benchmark')
  for (const width of [820, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => scrollTo(0, 0))
  await screenshot(page, 'scenario-lab-mobile.png')
  expect(external).toEqual([])
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([])
  await page.getByRole('link', { name: 'WarmRelay', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to WarmRelay' })).toBeVisible()
})
