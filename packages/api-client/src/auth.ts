import { sessionResponseSchema, type SessionResponse } from '@quiver/types'
import { ApiError, isProblemJsonContentType, parseProblemBody } from './errors.js'
import type { ApiRequester } from './client.js'
import { parseWithSchema } from './parseResponse.js'

export type InitiateAuthBody = { email: string; next?: string }
export type InitiateAuthSignInOptions = { emailOtp: boolean; cognitoHosted: boolean }
export type InitiateAuthResponse = {
  redirectUrl: string | null
  signInOptions?: InitiateAuthSignInOptions
}

export type AuthOtpStartBody = { email: string }
export type AuthOtpStartResponse = { otpAttemptId: string | null }

export type AuthOtpVerifyBody = {
  otpAttemptId: string
  email: string
  code: string
  next?: string
}
export type AuthOtpVerifyResponse = { ok: true; next: string }
export type RefreshTokenResponse = { expiresIn: number; cognitoSub: string }
export type { SessionResponse }

export type AuthCallbackQuery = {
  code?: string
  state?: string
  error?: string
}

export type AuthApi = {
  initiate(body: InitiateAuthBody): Promise<InitiateAuthResponse>
  otpStart(body: AuthOtpStartBody): Promise<AuthOtpStartResponse>
  otpVerify(body: AuthOtpVerifyBody): Promise<AuthOtpVerifyResponse>
  /**
   * Completes `GET /auth/callback` with `redirect: manual`.
   * The browser normally performs this navigation; use this in tests or non-browser hosts.
   */
  callback(query: AuthCallbackQuery): Promise<{ status: number; location: string | null }>
  refresh(): Promise<RefreshTokenResponse>
  logout(): Promise<void>
  session(xOrgContext?: string): Promise<SessionResponse>
  /**
   * `GET /auth/session`; returns `null` on 401, rethrows other failures.
   * Optional `xOrgContext` is sent as `X-Org-Context` so `canAccessPhi` reflects
   * the effective org (e.g. `/admin/orgs/:slug/...`).
   */
  currentSession(xOrgContext?: string): Promise<SessionResponse | null>
}

function buildQuery(q: AuthCallbackQuery): string {
  const u = new URLSearchParams()
  if (q.code != null) {
    u.set('code', q.code)
  }
  if (q.state != null) {
    u.set('state', q.state)
  }
  if (q.error != null) {
    u.set('error', q.error)
  }
  const s = u.toString()
  return s.length > 0 ? `?${s}` : ''
}

export function createAuthApi(client: ApiRequester): AuthApi {
  return {
    initiate(body) {
      return client.request<InitiateAuthResponse>('POST', '/auth/initiate', { body })
    },

    otpStart(body) {
      return client.request<AuthOtpStartResponse>('POST', '/auth/otp/start', { body })
    },

    otpVerify(body) {
      return client.request<AuthOtpVerifyResponse>('POST', '/auth/otp/verify', { body })
    },

    async callback(query) {
      const { baseUrl, fetchImpl, defaultHeaders } = client.getHttpContext()
      const path = `/auth/callback${buildQuery(query)}`
      const url = `${baseUrl}${path}`
      const headers = new Headers(defaultHeaders)
      const res = await fetchImpl(url, {
        method: 'GET',
        credentials: 'include',
        redirect: 'manual',
        headers,
      })
      return { status: res.status, location: res.headers.get('Location') }
    },

    refresh() {
      return client.request<RefreshTokenResponse>('POST', '/auth/token/refresh', {})
    },

    async logout() {
      await client.request<undefined>('POST', '/auth/logout', {})
    },

    async session(xOrgContext) {
      const raw = await client.request<unknown>('GET', '/auth/session', {
        ...(xOrgContext != null && xOrgContext.length > 0 ? { xOrgContext } : {}),
      })
      return parseWithSchema(sessionResponseSchema, raw, 'SessionResponse')
    },

    async currentSession(xOrgContext) {
      const { baseUrl, fetchImpl, defaultHeaders } = client.getHttpContext()
      const url = `${baseUrl}/auth/session`
      const headers = new Headers(defaultHeaders)
      if (xOrgContext != null && xOrgContext.length > 0) {
        headers.set('X-Org-Context', xOrgContext)
      }
      const res = await fetchImpl(url, {
        method: 'GET',
        credentials: 'include',
        headers,
      })
      if (res.status === 401) {
        return null
      }
      if (!res.ok) {
        const ct = res.headers.get('content-type')
        const bodyText = await res.text()
        if (isProblemJsonContentType(ct)) {
          try {
            const parsed = parseProblemBody(JSON.parse(bodyText) as unknown)
            if (parsed != null) {
              throw new ApiError(parsed)
            }
          } catch (e) {
            if (e instanceof ApiError) {
              throw e
            }
          }
        }
        throw new ApiError({
          type: 'about:blank',
          title: res.statusText || 'Request failed',
          status: res.status,
          detail: bodyText.slice(0, 500),
        })
      }
      const bodyText = await res.text()
      try {
        const j = JSON.parse(bodyText) as unknown
        return parseWithSchema(sessionResponseSchema, j, 'SessionResponse')
      } catch (e) {
        if (e instanceof ApiError) throw e
        throw new ApiError({
          type: 'about:blank',
          title: 'Invalid JSON response',
          status: res.status,
          detail: 'Response body is not valid JSON',
          cause: e,
        })
      }
    },
  }
}
