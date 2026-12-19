// Invoked by scripts.check_demand_live only. Never trace or log credentials.
import { chromium, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const { apiUrl, users } = JSON.parse(readFileSync(0, 'utf8'))
const origin = 'https://main.d1ay6pr129wze4.amplifyapp.com'
const browser = await chromium.launch({ channel: process.env.WARMRELAY_BROWSER_CHANNEL || undefined })
const errors = []
async function login(user, role) {
  const page = await browser.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', () => errors.push('page error'))
  await page.goto(origin)
  assert.equal(new URL(page.url()).origin, origin)
  await page.getByLabel('Username', { exact: true }).fill(user)
  await page.getByLabel('Password', { exact: true }).fill(users[user]).catch(() => { throw Error('Password field unavailable') })
  const state = page.waitForResponse(r => r.url() === apiUrl + '/v1/state' && r.request().method() === 'GET')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  assert.equal((await state).status(), 200)
  await page.getByRole('heading', { name: role + ' dashboard' }).waitFor()
  console.error(role, 'authenticated GET 200')
  return page
}

try {
  const volunteer = await login('vol-01', 'Volunteer')
  await expect(volunteer.getByRole('button', { name: /Edit demand/ })).toHaveCount(0)
  await volunteer.close()
  const page = await login('coord-01', 'Coordinator')
  await page.getByText('North Night Shelter has the highest urgency among feasible destinations.').waitFor()
  await page.getByRole('button', { name: 'Edit demand for North Night Shelter' }).click()
  await page.getByLabel('Outstanding blankets').fill('7')
  await page.getByRole('combobox', { name: 'Urgency' }).selectOption('STANDARD')
  const response = page.waitForResponse(r => r.url() === apiUrl + '/v1/shelters/shelter-01/demand'
    && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Save demand' }).click()
  const result = await response
  const request = result.request()
  const body = request.postDataJSON()
  // Send only the fields needed for the parent's receipt comparison via its private pipe.
  console.log(JSON.stringify({ body, key: await request.headerValue('idempotency-key'),
    status: result.status(), response: await result.json() }))
  assert.equal(result.status(), 200)
  assert.deepEqual(body, { outstanding: 7, priority: 'STANDARD', expectedVersion: 0 })
  await page.getByText('East Community Shelter has the highest urgency among feasible destinations.').waitFor()
  const row = page.locator('.shelter-row').filter({ hasText: 'North Night Shelter' })
  await expect(row.locator('dd').first()).toHaveText('7')
  await expect(row.locator('.priority')).toHaveText('standard')
  assert.equal(errors.length, 0)
  console.error('Hosted board confirmed North 7 STANDARD and East recommendation, no page errors')
} finally {
  await browser.close()
}
