import assert from 'node:assert/strict'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { screenshot } from './screenshot'

test('fixture race, reservation conservation and replacement delivery', async ({ context, baseURL }) => {
  const errors: string[] = []
  let external = 0
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === new URL(baseURL!).origin) return route.continue()
    external++
    return route.abort()
  })
  const watch = (page: Page) => page.on('pageerror', error => errors.push(error.message))

  async function open(account: string, width = 1440) {
    const page = await context.newPage()
    watch(page)
    await page.setViewportSize({ width, height: width < 500 ? 844 : 960 })
    await page.goto('/')
    await page.getByRole('button', { name: 'Local fixtures', exact: true }).click()
    await page.getByRole('radio', { name: new RegExp(account) }).check()
    await page.getByRole('button', { name: 'Open fixture' }).click()
    await page.getByRole('heading', { name: account === 'Coordinator' ? 'Coordinator dashboard' : 'Volunteer dashboard' }).waitFor()
    await page.getByRole('checkbox', { name: 'Auto refresh' }).uncheck()
    return page
  }
  async function refresh(page: Page) {
    const button = page.getByRole('button', { name: 'Refresh', exact: true })
    await button.click()
  }
  async function counters(page: Page, place: string, expected: Record<string, number>) {
    const row = page.locator('.resource-row').filter({ has: page.getByRole('heading', { name: place, exact: true }) })
    await row.waitFor()
    const result = async () => Object.fromEntries(await row.locator('dl > div').evaluateAll(entries =>
      entries.map(entry => [entry.querySelector('dt')!.textContent, Number(entry.querySelector('dd')!.textContent)])))
    await expect.poll(result).toEqual(expected)
  }
  const entry = await context.newPage()
  await entry.setViewportSize({ width: 1440, height: 960 })
  await entry.goto('/')
  await screenshot(entry, '01-sign-in.png')
  await entry.close()
  const coord = await open('Coordinator')
  assert.equal(await coord.getByRole('button', { name: 'Sign out' }).count(), 1)
  await coord.getByText('Fixed scenario baseline', { exact: true }).waitFor()
  await screenshot(coord, '02-coordinator.png')
  await coord.getByRole('button', { name: '12-fixture benchmark' }).click()
  await coord.getByText('Offline synthetic benchmark', { exact: true }).waitFor()
  await coord.getByText(/60 more urgent blankets/).waitFor()
  await screenshot(coord, '03-allocation-evidence.png', '#evidence')
  await coord.getByRole('button', { name: 'Scenario baseline' }).click()
  await coord.evaluate(() => window.scrollTo(0, 0))

  const one = await open('Volunteer 1', 390)
  const two = await open('Volunteer 2', 390)
  for (const page of [one, two]) {
    assert.equal(await page.getByRole('heading', { name: 'Inventory & shelter demand' }).count(), 0)
  }
  await counters(coord, 'Campus Collection Point', { Available: 10, Reserved: 0 })
  await coord.getByRole('button', { name: 'Publish offer' }).click()
  await coord.getByText('Delivery offer published', { exact: true }).waitFor()
  await coord.getByText('Version 1', { exact: true }).waitFor()
  await counters(coord, 'Campus Collection Point', { Available: 10, Reserved: 0 })
  await Promise.all([refresh(one), refresh(two)])
  await Promise.all([one, two].map(page => page.getByRole('button', { name: 'Claim delivery' }).waitFor()))
  await Promise.all([one, two].map(page => page.getByRole('button', { name: 'Claim delivery' }).click()))
  const won = await Promise.race([one, two].map(page => page.getByText('Delivery claimed', { exact: true }).waitFor().then(() => page)))
  const lost = won === one ? two : one
  await lost.getByRole('alert').filter({ hasText: 'Delivery already claimed' }).waitFor()
  await lost.getByText('No offers are currently available.', { exact: false }).waitFor()
  await expect(lost.getByText('Version 2', { exact: true })).toHaveCount(0)
  await screenshot(lost, '04-claim-conflict-mobile.png')
  await won.getByText('Version 2', { exact: true }).waitFor()
  await refresh(coord)
  await counters(coord, 'Campus Collection Point', { Available: 0, Reserved: 10 })
  await counters(coord, 'North Night Shelter', { Unallocated: 0, Incoming: 10, Delivered: 0 })
  await won.getByRole('button', { name: 'Cancel delivery' }).click()
  await won.getByRole('button', { name: 'Confirm cancellation' }).click()
  await won.getByText('Delivery cancelled', { exact: true }).waitFor()
  await won.getByText('Version 3', { exact: true }).waitFor()
  await refresh(coord)
  await counters(coord, 'Campus Collection Point', { Available: 10, Reserved: 0 })
  await counters(coord, 'North Night Shelter', { Unallocated: 10, Incoming: 0, Delivered: 0 })
  await coord.getByText('Replacement ready').waitFor()
  await coord.getByRole('button', { name: 'Dismiss notification' }).click()
  await coord.evaluate(() => window.scrollTo(0, 0))
  await screenshot(coord, '05-cancellation-recovery.png')
  await coord.getByRole('button', { name: 'Publish offer' }).click()
  await coord.getByText('Version 1', { exact: true }).waitFor()
  await coord.getByText('Version 3', { exact: true }).waitFor()
  await refresh(lost)
  await lost.getByRole('button', { name: 'Claim delivery' }).click()
  await lost.getByRole('button', { name: 'Confirm pickup' }).click()
  await lost.getByRole('button', { name: 'Confirm delivery' }).waitFor()
  assert.equal(await lost.getByRole('button', { name: 'Cancel delivery' }).count(), 0)
  await screenshot(lost, '06-volunteer-delivery-mobile.png')
  await lost.getByRole('button', { name: 'Confirm delivery' }).click()
  await lost.getByText('Delivery completed', { exact: true }).waitFor()
  await lost.getByText('Version 4', { exact: true }).waitFor()
  await refresh(coord)
  await counters(coord, 'North Night Shelter', { Unallocated: 0, Incoming: 0, Delivered: 10 })
  await counters(coord, 'Community Collection Point', { Available: 6, Reserved: 0 })
  await coord.getByText('No eligible recommendation').waitFor()
  for (const [page, width] of [[coord, 1440], [coord, 820], [coord, 390], [coord, 320], [lost, 820], [lost, 390], [lost, 320]] as const) {
    await page.setViewportSize({ width, height: 830 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow at ' + width)
  }
  await lost.reload()
  await lost.getByRole('heading', { name: 'Volunteer dashboard' }).waitFor()
  await lost.getByText('Version 4', { exact: true }).waitFor()
  await coord.getByRole('button', { name: 'Reset fixture' }).click()
  await coord.getByRole('button', { name: 'Confirm fixture reset' }).click()
  await coord.getByText('Local fixture reset', { exact: true }).waitFor()
  await counters(coord, 'Campus Collection Point', { Available: 10, Reserved: 0 })
  await refresh(lost)
  await lost.getByText('Completed and cancelled runs will appear here.').waitFor()
  await lost.getByRole('button', { name: 'Sign out' }).click()
  await lost.getByRole('heading', { name: 'Sign in to WarmRelay' }).waitFor()
  assert.equal(external, 0, 'Fixture mode attempted an external request')
  assert.deepEqual(errors, [])
})
