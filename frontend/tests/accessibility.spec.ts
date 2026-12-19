import { createRequire } from 'node:module'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { screenshot } from './screenshot'

const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js')

async function audit(page: Page) {
  await page.addScriptTag({ path: axePath })
  const violations = await page.evaluate(async () => {
    const { axe } = window as typeof window & { axe: typeof import('axe-core') }
    const result = await axe.run()
    return result.violations.map(violation => ({ id: violation.id, targets: violation.nodes.map(node => node.target) }))
  })
  expect(violations).toEqual([])
}

test('desktop sign-in, tablet network and phone volunteer empty state are accessible', async ({ page, context }) => {
  await context.route('**/*', route =>
    new URL(route.request().url()).origin === 'http://localhost:5174' ? route.continue() : route.abort())
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Sign in to WarmRelay' })).toBeVisible()
  await audit(page)

  async function enter(role: RegExp) {
    await page.getByRole('button', { name: 'Local fixtures', exact: true }).click()
    await page.getByRole('radio', { name: role }).check()
    await page.getByRole('button', { name: 'Open fixture' }).click()
  }

  await page.setViewportSize({ width: 820, height: 1000 })
  await enter(/^Coordinator/)
  const location = page.getByRole('button', { name: /Community.*available/ })
  await expect(location).toBeVisible()
  await screenshot(page, '07-coordinator-tablet.png')
  await location.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText(/Below one 10-blanket load/)).toBeVisible()
  await audit(page)
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)

  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await enter(/^Volunteer 1/)
  await expect(page.getByText(/No offers are currently available/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reset fixture' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Publish offer' })).toHaveCount(0)
  await audit(page)
})
