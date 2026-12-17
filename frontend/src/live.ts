import { Amplify } from 'aws-amplify'
import { fetchAuthSession, signIn, signOut } from 'aws-amplify/auth'
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito'
import { sessionStorage as amplifySessionStorage } from 'aws-amplify/utils'
import { RelayError } from './relay'
import type { Board, Operation, Relay } from './relay'

const userPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID?.trim()
const userPoolClientId = import.meta.env.VITE_COGNITO_USER_POOL_CLIENT_ID?.trim()
const region = import.meta.env.VITE_AWS_REGION?.trim()

function apiRoot(value: string | undefined) {
  try {
    const url = new URL(value ?? '')
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) return null
    return url.origin
  } catch {
    return null
  }
}

const baseUrl = apiRoot(import.meta.env.VITE_API_BASE_URL)
export const liveConfigured = Boolean(baseUrl && region && userPoolId?.startsWith(region + '_') && userPoolClientId)
let initialized = false

function configureAuth() {
  if (initialized) return
  if (!liveConfigured || !userPoolId || !userPoolClientId) throw new Error('AWS configuration is missing.')
  Amplify.configure({ Auth: { Cognito: { userPoolId, userPoolClientId, loginWith: { username: true } } } })
  cognitoUserPoolsTokenProvider.setKeyValueStorage(amplifySessionStorage)
  initialized = true
}

export async function loginLive(username: string, password: string) {
  configureAuth()
  const credentials = { username, password, options: { authFlowType: 'USER_SRP_AUTH' as const } }
  const result = await signIn(credentials).catch(async (error: unknown) => {
    if (!(error instanceof Error) || error.name !== 'UserAlreadyAuthenticatedException') throw error
    await signOut()
    return signIn(credentials)
  })
  if (!result.isSignedIn) {
    if (result.nextStep.signInStep === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') {
      throw new SignInNotice('Your account requires a new password. Contact the demo account administrator.')
    }
    throw new SignInNotice('Your account requires an additional sign-in step. Contact the demo account administrator.')
  }
}

class SignInNotice extends Error {}

export function describeSignInError(error: unknown) {
  if (error instanceof SignInNotice) return error.message
  if (error instanceof Error) {
    switch (error.name) {
      case 'NotAuthorizedException':
      case 'UserNotFoundException':
        return 'The username or password is incorrect.'
      case 'UserNotConfirmedException':
      case 'PasswordResetRequiredException':
        return 'Your account needs attention. Contact the demo account administrator.'
      case 'TooManyRequestsException':
      case 'LimitExceededException':
        return 'Too many sign-in attempts. Wait a moment and try again.'
    }
  }
  return 'Could not sign in to AWS Cognito. Check your connection and try again.'
}

export async function logoutLive() {
  configureAuth()
  try {
    await signOut()
  } finally {
    // Clear this tab even if the remote revocation could not be completed.
    await cognitoUserPoolsTokenProvider.authTokenStore.clearTokens()
  }
}

async function accessToken(forceRefresh: boolean, signal: AbortSignal) {
  configureAuth()
  signal.throwIfAborted()
  try {
    const session = await fetchAuthSession({ forceRefresh })
    signal.throwIfAborted()
    if (!session.tokens?.accessToken) throw new RelayError(401, 'UNAUTHENTICATED')
    return session.tokens.accessToken.toString()
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof RelayError) throw error
    if (error instanceof Error && ['NotAuthorizedException', 'UserUnAuthenticatedException', 'UserNotFoundException', 'UserNotConfirmedException', 'PasswordResetRequiredException', 'RefreshTokenReuseException'].includes(error.name)) {
      throw new RelayError(401, 'UNAUTHENTICATED')
    }
    throw new RelayError(0)
  }
}

async function request(path: string, signal: AbortSignal, operation?: Operation): Promise<unknown> {
  if (path !== '/v1/state' && path !== '/v1/runs' && !/^\/v1\/runs\/[^/?#]+\/actions$/.test(path)) {
    throw new RelayError(400, 'INVALID_REQUEST')
  }
  async function send(forceRefresh: boolean) {
    const token = await accessToken(forceRefresh, signal)
    const headers = new Headers({ Authorization: `Bearer ${token}` })
    if (operation) {
      headers.set('Content-Type', 'application/json')
      headers.set('Idempotency-Key', operation.key)
    }
    try {
      return await fetch(baseUrl + path, {
        method: operation ? 'POST' : 'GET',
        headers,
        body: operation?.body,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      })
    } catch {
      signal.throwIfAborted()
      throw new RelayError(0)
    }
  }

  let response = await send(false)
  if (response.status === 401) {
    await response.body?.cancel().catch(() => undefined)
    response = await send(true)
  }
  const payload = await response.json().catch(() => null)
  signal.throwIfAborted()
  if (!response.ok) {
    const code = typeof payload?.error?.code === 'string' ? payload.error.code : ''
    throw new RelayError(response.status, code)
  }
  if (response.status !== (operation?.kind === 'PUBLISH' ? 201 : 200)) throw new RelayError(0)
  return payload
}

function isBoard(payload: unknown): payload is Board {
  if (!payload || typeof payload !== 'object') return false
  const board = payload as Partial<Board>
  return typeof board.viewer?.userId === 'string'
    && (board.viewer.role === 'COORDINATOR' || board.viewer.role === 'VOLUNTEER')
    && Array.isArray(board.hubs) && Array.isArray(board.shelters) && Array.isArray(board.runs)
    && Object.hasOwn(board, 'recommendation') && Object.hasOwn(board, 'comparison')
}

export const liveRelay: Relay = {
  source: 'live',
  async getState(signal) {
    const board = await request('/v1/state', signal)
    if (!isBoard(board)) throw new RelayError(0)
    return { board, scope: `${baseUrl}|${userPoolId}` }
  },
  async send(operation, _scope, signal) {
    const response = await request(operation.path, signal, operation)
    if (!response || typeof (response as { run?: { id?: unknown } }).run?.id !== 'string') throw new RelayError(0)
  },
}
