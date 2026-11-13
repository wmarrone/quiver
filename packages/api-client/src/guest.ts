import {
  listFilename,
  marketingGuestRunsResponseSchema,
  marketingGuestStartResponseSchema,
  type GuestClaimRequest,
  type MarketingGuestDownloadSelection,
  type MarketingGuestRunsResponse,
  type GuestClaimResponse,
  type GuestItemDetailResponse,
  type GuestPacketResponse,
  type GuestSaveResponseRequest,
  type GuestStartEmailOtpResponse,
  type GuestSubmitItemResponse,
  type GuestVerifyRequest,
} from '@quiver/types'
import { parseProblemBody } from './errors.js'
import { parseWithSchema } from './parseResponse.js'

export type GuestFieldError = { questionId: string; message: string }

export class GuestApiError extends Error {
  readonly status: number
  readonly type?: string
  readonly fieldErrors?: GuestFieldError[]

  constructor(message: string, status: number, fieldErrors?: GuestFieldError[], type?: string) {
    super(message)
    this.name = 'GuestApiError'
    this.status = status
    this.type = type
    this.fieldErrors = fieldErrors
  }
}

/** Guest API client interface — implemented by delivery apps (FEAT-41/42). */
export type MarketingGuestApi = {
  start(grantSlug: string): Promise<{ grantSlug: string; listName?: string }>
  startEmailOtp(grantSlug: string): Promise<{ attemptId: string; devCode?: string }>
  verify(body: {
    grantSlug: string
    attemptId: string
    code: string
  }): Promise<{ verified: boolean }>
  listRuns(grantSlug: string): Promise<MarketingGuestRunsResponse>
  downloadCsv(
    grantSlug: string,
    selection?: MarketingGuestDownloadSelection,
  ): Promise<{ filename: string; csv: string }>
}

export type GuestApi = {
  claim(body: GuestClaimRequest): Promise<GuestClaimResponse>
  startEmailOtp(): Promise<GuestStartEmailOtpResponse>
  verify(body: GuestVerifyRequest): Promise<{ verified: boolean }>
  getPacket(): Promise<GuestPacketResponse>
  getItem(itemId: number): Promise<GuestItemDetailResponse>
  saveResponse(itemId: number, body: GuestSaveResponseRequest): Promise<{ saved: boolean }>
  submitItem(itemId: number, body?: GuestSaveResponseRequest): Promise<GuestSubmitItemResponse>
  attest(itemId: number, body: GuestSaveResponseRequest): Promise<{ attested: boolean }>
  noteActivity(): Promise<void>
  getConsentCopy(itemId: number): Promise<string>
  logout(): Promise<void>
}

export type GuestApiClientConfig = {
  baseUrl: string
  fetch?: typeof globalThis.fetch
}

/**
 * Factory for delivery apps. Uses `/guest/*` with credentials (guest session cookie).
 */
export function createGuestApi(config: GuestApiClientConfig): GuestApi {
  const baseUrl = config.baseUrl.replace(/\/+$/, '')
  const fetchImpl = config.fetch ?? globalThis.fetch.bind(globalThis)

  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ): Promise<T> {
    const res = await fetchImpl(`${baseUrl}${path}`, {
      method,
      credentials: 'include',
      headers: {
        ...(body != null ? { 'Content-Type': 'application/json' } : {}),
        ...extraHeaders,
      },
      body: body != null ? JSON.stringify(body) : undefined,
    })
    if (res.status === 204) return undefined as T
    const text = await res.text()
    if (!res.ok) {
      let parsed: unknown = null
      try {
        parsed = text.length > 0 ? JSON.parse(text) : null
      } catch {
        parsed = null
      }
      const problem = parseProblemBody(parsed)
      if (problem != null) {
        const ext = parsed as Record<string, unknown>
        const rawErrors = ext.errors
        const fieldErrors =
          Array.isArray(rawErrors) &&
          rawErrors.every(
            (e) =>
              e != null &&
              typeof e === 'object' &&
              typeof (e as GuestFieldError).questionId === 'string' &&
              typeof (e as GuestFieldError).message === 'string',
          )
            ? (rawErrors as GuestFieldError[])
            : undefined
        throw new GuestApiError(
          problem.detail ?? problem.title,
          problem.status,
          fieldErrors,
          problem.type,
        )
      }
      throw new GuestApiError(text.slice(0, 200) || res.statusText, res.status)
    }
    return text.length > 0 ? (JSON.parse(text) as T) : (undefined as T)
  }

  return {
    claim: (body) => request('POST', '/guest/claim', body),
    startEmailOtp: () => request('POST', '/guest/verify/email/start'),
    verify: (body) => request('POST', '/guest/verify', body),
    getPacket: () => request('GET', '/guest/packet'),
    getItem: (itemId) => request('GET', `/guest/items/${itemId}`),
    saveResponse: (itemId, body) => request('PUT', `/guest/items/${itemId}/response`, body),
    submitItem: (itemId, body) => request('POST', `/guest/items/${itemId}/submit`, body),
    attest: (itemId, body) => request('POST', `/guest/items/${itemId}/attest`, body),
    noteActivity: () =>
      request('POST', '/guest/kiosk-activity', undefined, { 'X-Quiver-Kiosk-Activity': '1' }),
    getConsentCopy: async (itemId) => {
      const res = await fetchImpl(`${baseUrl}/guest/items/${itemId}/consent-copy`, {
        method: 'GET',
        credentials: 'include',
      })
      const text = await res.text()
      if (!res.ok) throw new GuestApiError(text.slice(0, 200) || res.statusText, res.status)
      return text
    },
    logout: () => request('POST', '/guest/logout'),
  }
}

export function createMarketingGuestApi(config: GuestApiClientConfig): MarketingGuestApi {
  const baseUrl = config.baseUrl.replace(/\/+$/, '')
  const fetchImpl = config.fetch ?? globalThis.fetch.bind(globalThis)

  async function requestJson<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetchImpl(`${baseUrl}${path}`, {
      method,
      credentials: 'include',
      headers: body != null ? { 'Content-Type': 'application/json' } : undefined,
      body: body != null ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    if (!res.ok) {
      let parsed: unknown = null
      try {
        parsed = text.length > 0 ? JSON.parse(text) : null
      } catch {
        parsed = null
      }
      const problem = parseProblemBody(parsed)
      if (problem != null) {
        throw new GuestApiError(problem.detail ?? problem.title, problem.status)
      }
      throw new GuestApiError(text.slice(0, 200) || res.statusText, res.status)
    }
    return text.length > 0 ? (JSON.parse(text) as T) : (undefined as T)
  }

  return {
    start: async (grantSlug) => {
      const data = await requestJson<unknown>('POST', '/guest/marketing/start', { grantSlug })
      return parseWithSchema(marketingGuestStartResponseSchema, data, 'guest.marketing.start')
    },
    startEmailOtp: (grantSlug) =>
      requestJson('POST', '/guest/marketing/verify/email/start', { grantSlug }),
    verify: (body) => requestJson('POST', '/guest/marketing/verify', body),
    async listRuns(grantSlug) {
      const query = encodeURIComponent(grantSlug)
      const data = await requestJson<unknown>('GET', `/guest/marketing/runs?grantSlug=${query}`)
      return parseWithSchema(marketingGuestRunsResponseSchema, data, 'guest.marketing.runs')
    },
    async downloadCsv(grantSlug, selection) {
      const params = new URLSearchParams()
      params.set('grantSlug', grantSlug)
      if (selection != null) {
        for (const slug of selection.runSlugs) params.append('runSlug', slug)
        if (selection.earlierItems) params.append('earlierItems', '1')
      }
      const res = await fetchImpl(`${baseUrl}/guest/marketing/csv?${params.toString()}`, {
        method: 'GET',
        credentials: 'include',
      })
      if (!res.ok) {
        throw new GuestApiError('Download unavailable', res.status)
      }
      const disposition = res.headers.get('Content-Disposition') ?? ''
      const match = /filename="([^"]+)"/.exec(disposition)
      const csv = await res.text()
      return { filename: match?.[1] ?? listFilename('', new Date()), csv }
    },
  }
}
