import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'

export async function screenshot(page: Page, filename: string, selector?: string) {
  const folder = process.env.WARMRELAY_SCREENSHOTS
  if (!folder) return
  await mkdir(folder, { recursive: true })
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const options = { path: join(folder, filename), animations: 'disabled', scale: 'css' } as const
  if (selector) await page.locator(selector).screenshot(options)
  else await page.screenshot(options)
}
