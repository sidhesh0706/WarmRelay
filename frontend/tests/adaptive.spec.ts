import { test, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { demandEntry, observations } from '../src/activity'
import type { Board, Shelter } from '../src/relay'
import { screenshot } from './screenshot'

test('priority displacement, retained offers and replay use response evidence', () => {
  const hub = { id: 'h', name: 'Campus', available: 10, reserved: 0 }
  const north: Shelter = { id: 'n', name: 'North', priority: 'CRITICAL', unallocated: 10, incoming: 0, delivered: 0, intakeCutoffAt: '2026-12-19T14:30:00Z' }
  const east = { ...north, id: 'e', name: 'East' }
  const board: Board = {
    viewer: { role: 'COORDINATOR', userId: 'test' }, hubs: [hub], shelters: [north, east], comparison: null, recommendation: null,
    runs: [{ id: 'opaque', status: 'OPEN', version: 1, hub, shelter: north, estimatedMinutes: 18, quantity: 10, assigneeUserId: null }],
  }
  const result = {
    shelter: { ...north, priority: 'STANDARD' as const }, withdrawnOfferIds: ['opaque'],
    recommendation: { hubId: hub.id, shelterId: east.id, quantity: 10, estimatedMinutes: 24, reason: 'East has priority.' },
  }
  const change = demandEntry(board, result, false)
  expect(change.comparison?.map(side => side.destination)).toEqual(['North', 'East'])
  expect(change.detail).toContain('priority plan')
  expect(change.detail).toContain('East has priority.')
  expect(demandEntry(board, result, true).comparison?.[0].destination).toContain('unavailable')
  const retained = demandEntry(board, { shelter: north, withdrawnOfferIds: [], recommendation: null }, false)
  expect(retained.detail).toContain('No offers withdrawn')
  expect(retained.comparison?.[1].destination).toBe('No new recommendation')
  const newer = { ...board, runs: [{ ...board.runs[0], version: 2 }] }
  expect(observations(board, newer)[0].title).toContain('Offer revised')
  expect(observations(newer, newer)).toEqual([])
  expect(observations(board, { ...board, runs: [] })[0].title).toContain('no longer listed')
})

test('AWS evidence switches between verified orders without network access', async ({ page, baseURL }) => {
  const external: string[] = []
  await page.route('**/*', route => {
    if (route.request().url().startsWith(baseURL!)) return route.continue()
    external.push(new URL(route.request().url()).hostname)
    return route.abort()
  })
  await page.goto('/')
  const entry = page.getByRole('button', { name: /demand changes mid-claim/ })
  await entry.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Stale claim rejected')
  await screenshot(page, 'edit-first.png', 'dialog')
  await dialog.getByText('Claim first').click()
  await expect(dialog).toContainText('10 reserved')
  for (const width of [820, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth)).toBeTruthy()
    if (width === 390) await screenshot(page, 'claim-first.png')
  }
  await page.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') })
  await expect(page.evaluate(async () => (await (window as any).axe.run()).violations.map((v: any) => v.id))).resolves.toEqual([])
  await dialog.getByText('Demand edit first').click()
  await expect(dialog).toContainText('East')
  await page.keyboard.press('Escape')
  await expect(entry).toBeFocused()
  await entry.click()
  await dialog.getByLabel('Close evidence').click()
  await expect(dialog).toBeHidden()
  expect(external).toEqual([])
})

test('mobile coordinator revises demand and volunteer sees distinct stale responses', async ({ page, baseURL }) => {
  const hub = { id: 'h', name: 'Campus Collection Point' }
  const north = { id: 'n', name: 'North Night Shelter', priority: 'CRITICAL', unallocated: 10, demandVersion: 0, incoming: 0, delivered: 0, intakeCutoffAt: '2026-12-19T14:30:00Z' }
  const east = { ...north, id: 'e', name: 'East Community Shelter', priority: 'HIGH' }
  const offer = { id: 'private-run', version: 1, status: 'OPEN', quantity: 10, estimatedMinutes: 18, hub, shelter: north, assigneeUserId: null }
  const recommendation = { hubId: hub.id, shelterId: east.id, quantity: 10, estimatedMinutes: 24, reason: 'East is the highest priority feasible destination.' }
  let withdrawn = false
  let claimed = false
  let volunteer = false
  let rejected = 0
  const now = Math.floor(Date.now() / 1000)
  function token(token_use: string) {
    return ['header', Buffer.from(JSON.stringify({ sub: 'tester', username: 'tester', iat: now, exp: now + 3600, token_use })).toString('base64url'), 'signature'].join('.')
  }
  await page.route('**/*', route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin === baseURL) return route.continue()
    const headers = { 'access-control-allow-origin': baseURL!, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' }
    const respond = (status: number, json: unknown) => route.fulfill({ status, headers, json })
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (url.hostname.startsWith('cognito-idp.')) return respond(200, { AuthenticationResult: {
      AccessToken: token('access'), IdToken: token('id'), RefreshToken: 'mock', ExpiresIn: 3600, TokenType: 'Bearer',
    } })
    if (url.pathname === '/v1/state') return respond(200, volunteer ? {
      viewer: { userId: 'tester', role: 'VOLUNTEER' }, hubs: [], shelters: [], comparison: null, recommendation: null,
      runs: rejected === 2 ? [] : [{ ...offer, version: 1 + rejected }],
    } : {
      viewer: { userId: 'tester', role: 'COORDINATOR' }, hubs: [{ ...hub, available: claimed ? 0 : 10, reserved: claimed ? 10 : 0 }],
      shelters: [north, east], comparison: null, recommendation: withdrawn ? recommendation : null,
      runs: withdrawn ? [] : claimed ? [{ ...offer, version: 2, status: 'CLAIMED', assigneeUserId: 'private-actor' }] : [offer],
    })
    if (url.pathname === '/v1/shelters/n/demand') {
      expect(req.postDataJSON()).toEqual({ outstanding: 0, expectedVersion: north.demandVersion, priority: north.priority })
      if (claimed) return respond(409, { error: { code: 'DEMAND_COMMITTED' } })
      withdrawn = true
      north.unallocated = 0
      north.demandVersion++
      return respond(200, { shelter: north, withdrawnOfferIds: [offer.id], recommendation })
    }
    if (url.pathname.endsWith('/actions')) {
      expect(req.postDataJSON()).toEqual({ action: 'CLAIM', expectedVersion: ++rejected })
      return respond(409, { error: { code: rejected === 1 ? 'STALE_VERSION' : 'RECOMMENDATION_STALE' } })
    }
    return route.abort()
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByLabel('Username').fill('tester')
  await page.getByLabel('Password', { exact: true }).fill('mock')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByLabel('Auto refresh').uncheck()
  const edit = page.getByLabel('Edit demand for North Night Shelter')
  const input = page.getByLabel('Outstanding blankets')
  const save = page.getByText('Save demand')
  const refresh = page.getByRole('button', { name: 'Refresh', exact: true })
  const log = page.getByRole('region', { name: 'Dispatch activity' })
  await edit.click()
  await input.fill('7')
  await expect(page.getByText('7 left to allocate')).toBeVisible()
  north.demandVersion++
  north.unallocated = 15
  await refresh.click()
  await expect(save).toBeDisabled()
  await page.getByText('Load latest values').click()
  await expect(input).toHaveValue('15')
  await input.fill('0')
  await save.click()
  await expect(log).toContainText('1 open offer withdrawn')
  await expect(log).toContainText('All demand here is covered or cleared.')
  await expect(log.locator('.dispatch-change')).toContainText('East Community Shelter')
  await expect(log.locator('.dispatch-change')).toContainText('North Night Shelter')
  await expect(log).not.toContainText('private-run')
  await expect(log.locator('li')).toHaveCount(2)
  await refresh.click()
  await expect(log.locator('li')).toHaveCount(2)
  for (const width of [320, 820, 1440]) {
    await page.setViewportSize({ width, height: 940 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  }
  await screenshot(page, 'adaptive-board.png')
  await page.setViewportSize({ width: 390, height: 844 })
  await edit.click()
  north.demandVersion++
  north.unallocated = 10
  withdrawn = false
  await refresh.click()
  await page.getByText('Load latest values').click()
  await input.fill('0')
  claimed = true
  north.incoming = 10
  north.unallocated = 0
  await save.click()
  await expect(page.getByRole('alert')).toContainText('Active delivery protected')
  await expect(page.locator('.protected-trip')).toContainText('minimum 10')
  await page.getByLabel('Dismiss notification').click()
  await edit.click()
  await input.fill('9')
  await expect(save).toBeDisabled()
  await input.fill('17')
  await expect(save).toBeEnabled()
  await page.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') })
  expect(await page.evaluate(async () => (await (window as any).axe.run()).violations.map((v: any) => [v.id, v.nodes.map((n: any) => n.target)]))).toEqual([])
  await screenshot(page, 'edit-mobile.png', '.shelter-row:first-of-type')
  await page.getByText('Close', { exact: true }).click()
  await page.getByRole('button', { name: /Show all .*observations/ }).click()
  await expect(log).not.toContainText('private-actor')
  await page.getByText('Show latest three').click()
  await expect(log.locator('li')).toHaveCount(3)
  volunteer = true
  await page.reload()
  const claim = page.getByText('Claim delivery', { exact: true })
  await claim.click()
  await expect(page.getByRole('alert')).toContainText('Offer revised')
  await page.getByText('View offers').click()
  await claim.click()
  await expect(page.getByRole('alert')).toContainText('Offer no longer eligible')
  await expect(claim).toHaveCount(0)
  await expect(log).not.toContainText('incoming protected')
})
