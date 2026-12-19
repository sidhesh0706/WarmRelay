import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'

test('Cognito session and API contract through intercepted requests', async ({ page, context, baseURL }) => {
  const base = new URL(baseURL!).origin
  const username = 'browser-check'
  const signedTokens = new Set<string>()
  const iat = Math.floor(Date.now() / 1000)
  function jwt(tokenUse: 'id' | 'access') {
    const parts = [{ alg: 'RS256' }, { sub: username, username, token_use: tokenUse, iat, exp: iat + 3600, jti: randomUUID(), origin_jti: randomUUID() }]
    const value = parts.map(part => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.') + '.' + Buffer.from(randomUUID()).toString('base64url')
    if (tokenUse === 'access') signedTokens.add(value)
    return value
  }
  function authResult() {
    return { AuthenticationResult: { AccessToken: jwt('access'), IdToken: jwt('id'), RefreshToken: randomUUID(), ExpiresIn: 3600, TokenType: 'Bearer' } }
  }

  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const recommendation = { hubId: 'hub-a', shelterId: 'shelter-a', quantity: 10, estimatedMinutes: 18, reason: 'Earliest urgent intake cutoff.' }
  const hub = { id: 'hub-a', name: 'Contract Test Hub' }
  const shelter = { id: 'shelter-a', name: 'Contract Test Shelter' }
  const run = { id: 'contract-run', version: 1, status: 'OPEN', quantity: 10, estimatedMinutes: 18, hub, shelter, assigneeUserId: null }
  let updated = false
  const requestShelter = { ...shelter, priority: 'HIGH', unallocated: 10, incoming: 0, delivered: 0, intakeCutoffAt: '2026-12-19T14:30:00Z' }
  const revised = { ...requestShelter, priority: 'CRITICAL', unallocated: 25, demandVersion: 1 }
  let published = false
  let denyFirstSignIn = true
  let denyNextState = true
  let denyAllState = false
  let malformedNextState = false
  let releaseInitialState!: () => void
  const initialState = new Promise<void>(resolve => { releaseInitialState = resolve })
  let volunteer = false
  let claimRejected = false
  let forbiddenKey: string | undefined
  let refreshes = 0
  let signOuts = 0
  let getsAfterPublish = 0
  const outgoing: Array<{ key: string; body: string | null }> = []
  const headers = {
    'access-control-allow-origin': base,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': '*',
    'content-type': 'application/json',
  }
  await context.route('**/*', async route => {
    try {
      const request = route.request()
      const url = new URL(request.url())
      const outgoingHeaders = request.headers()
      const reply = (status: number, json: unknown) => route.fulfill({ status, headers, json })
      if (url.origin === base) return route.continue()
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (url.hostname.startsWith('cognito-idp.')) {
        const operation = outgoingHeaders['x-amz-target']?.split('.').at(-1)
        if (operation === 'InitiateAuth') {
          const input = request.postDataJSON()
          assert.equal(input.AuthFlow, 'USER_SRP_AUTH')
          assert.equal(input.AuthParameters.USERNAME, username)
          assert.ok(input.AuthParameters.SRP_A)
          assert.equal('PASSWORD' in input.AuthParameters, false)
          if (denyFirstSignIn) {
            denyFirstSignIn = false
            return reply(400, { __type: 'NotAuthorizedException', message: 'Rejected mock password' })
          }
          return reply(200, authResult())
        }
        if (operation === 'GetTokensFromRefreshToken') {
          refreshes++
          return reply(200, authResult())
        }
        if (operation === 'RevokeToken') {
          signOuts++
          return reply(200, {})
        }
        throw new Error('Unexpected Cognito operation ' + operation)
      }
      if (url.hostname.includes('.execute-api.')) {
        assert.ok(outgoingHeaders.authorization?.startsWith('Bearer '), 'Missing bearer scheme')
        assert.ok(signedTokens.has(outgoingHeaders.authorization.slice(7)), 'API did not receive the Cognito access token')
        if (url.pathname === '/v1/state') {
          assert.equal(request.method(), 'GET')
          assert.equal(request.postData(), null)
          assert.equal(outgoingHeaders['idempotency-key'], undefined)
          if (denyAllState || denyNextState) {
            if (denyNextState) await initialState
            denyNextState = false
            return reply(401, { message: 'Unauthorized' })
          }
          if (malformedNextState) {
            malformedNextState = false
            return reply(200, {
              viewer: { userId: username, role: 'COORDINATOR' }, hubs: [], shelters: [null],
              recommendation: null, comparison: null, runs: [],
            })
          }
          if (published) getsAfterPublish++
          if (volunteer) return reply(200, {
            viewer: { userId: username, role: 'VOLUNTEER' },
            hubs: [], shelters: [], recommendation: null, comparison: null, runs: claimRejected ? [] : [run],
          })
          return reply(200, {
            viewer: { userId: username, role: 'COORDINATOR' },
            hubs: [{ ...hub, available: 10, reserved: 0 }],
            shelters: [updated ? revised : requestShelter],
            recommendation: published ? null : recommendation,
            comparison: null, runs: published ? [run] : [],
          })
        }
        assert.equal(request.method(), 'POST')
        assert.equal(outgoingHeaders['content-type'], 'application/json')
        assert.match(outgoingHeaders['idempotency-key'], /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i)
        if (volunteer) {
          assert.equal(url.pathname, '/v1/runs/contract-run/actions')
          assert.deepEqual(request.postDataJSON(), { action: 'CLAIM', expectedVersion: 1 })
          if (!forbiddenKey) {
            forbiddenKey = outgoingHeaders['idempotency-key']
            return reply(403, { error: { code: 'FORBIDDEN' } })
          }
          assert.notEqual(outgoingHeaders['idempotency-key'], forbiddenKey)
          claimRejected = true
          return reply(409, { error: { code: 'ALREADY_CLAIMED', message: 'This run was already claimed.' } })
        }
        if (url.pathname === '/v1/shelters/shelter-a/demand') {
          assert.deepEqual(request.postDataJSON(), { outstanding: 25, priority: 'CRITICAL', expectedVersion: 0 })
          updated = true
          return reply(200, { shelter: revised, recommendation, withdrawnOfferIds: [] })
        }
        assert.equal(url.pathname, '/v1/runs')
        assert.deepEqual(request.postDataJSON(), { hubId: 'hub-a', shelterId: 'shelter-a' })
        outgoing.push({ key: outgoingHeaders['idempotency-key'], body: request.postData() })
        if (outgoing.length === 1) return reply(429, { message: 'Too Many Requests' })
        if (outgoing.length === 2) return reply(503, { error: { code: 'SERVICE_UNAVAILABLE' } })
        if (outgoing.length === 3) return route.abort('failed')
        published = true
        return reply(201, { run })
      }
      throw new Error('Unexpected network destination in intercepted test')
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error))
      await route.abort().catch(() => undefined)
    }
  })

  async function login() {
    await page.getByLabel('Username', { exact: true }).fill(username)
    await page.getByLabel('Password', { exact: true }).fill(randomUUID())
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  }

  await page.goto('/')
  await login()
  await page.getByText('The username or password is incorrect.').waitFor()
  await login()
  await expect(page.getByRole('status').filter({ hasText: 'Loading board' })).toBeVisible()
  releaseInitialState()
  await page.getByRole('heading', { name: 'Coordinator dashboard' }).waitFor()
  assert.equal(refreshes, 1)
  await page.getByRole('checkbox', { name: 'Auto refresh' }).uncheck()
  const refresh = page.getByRole('button', { name: 'Refresh', exact: true })
  const publish = page.getByRole('button', { name: 'Publish offer' })
  await page.getByRole('button', { name: /Edit demand for Contract Test Shelter/ }).click()
  await page.getByLabel('Outstanding blankets').fill('25')
  await page.getByRole('combobox', { name: 'Urgency' }).selectOption('CRITICAL')
  await page.getByRole('button', { name: 'Save demand' }).click()
  await expect(page.locator('.shelter-row')).toContainText('25')
  await expect(page.locator('.shelter-row')).toContainText('critical')
  assert.equal(updated, true)
  malformedNextState = true
  await refresh.click()
  await expect(page.getByRole('alert')).toContainText('WarmRelay returned unexpected data.')
  await expect(publish).toBeDisabled()
  await refresh.click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await publish.click()
  await page.getByRole('button', { name: 'Retry action' }).waitFor()
  assert.equal(outgoing.length, 3)
  await page.reload()
  await page.getByRole('button', { name: 'Retry action' }).waitFor()
  assert.equal(outgoing.length, 3)
  await page.getByRole('button', { name: 'Retry action' }).click()
  await page.getByText('Version 1', { exact: true }).waitFor()
  assert.equal(outgoing.length, 4)
  assert.ok(outgoing.every(operation => operation.key === outgoing[0].key && operation.body === outgoing[0].body), 'Retry key or exact body changed')
  assert.ok(getsAfterPublish > 0)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('heading', { name: 'Sign in to WarmRelay' }).waitFor()
  assert.ok(signOuts > 0)
  assert.equal(await page.evaluate(() => Object.keys(sessionStorage).some(key => key.endsWith('.accessToken'))), false)
  volunteer = true
  await login()
  await page.getByRole('heading', { name: 'Volunteer dashboard' }).waitFor()
  await expect(page.getByRole('button', { name: /Edit demand/ })).toHaveCount(0)
  const claim = page.getByRole('button', { name: 'Claim delivery' })
  await claim.click()
  await expect(page.getByRole('alert')).toContainText('Your account cannot perform this action.')
  await claim.click()
  await page.getByText('Delivery already claimed', { exact: true }).waitFor()
  await page.getByText(/No offers are currently available/).waitFor()
  assert.equal(claimRejected, true)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('heading', { name: 'Sign in to WarmRelay' }).waitFor()
  denyAllState = true
  await login()
  await page.getByText('Your AWS session ended. Sign in again to continue.').waitFor()
  assert.ok(refreshes >= 2)
  assert.deepEqual(errors, [])
})
