import type {
  SellerAcquisitionDealResponse,
  SellerPatchAcquisitionDealRequest,
} from '@quiver/types'
import { parseProblemBody } from './errors.js'

export class AcquisitionSellerApiError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'AcquisitionSellerApiError'
    this.status = status
  }
}

export type AcquisitionSellerApi = {
  claim(token: string): Promise<SellerAcquisitionDealResponse>
  getDeal(): Promise<SellerAcquisitionDealResponse>
  patchDeal(body: SellerPatchAcquisitionDealRequest): Promise<SellerAcquisitionDealResponse>
  logout(): Promise<void>
}

export type AcquisitionSellerApiClientConfig = {
  baseUrl: string
  fetch?: typeof globalThis.fetch
}

export function createAcquisitionSellerApi(
  config: AcquisitionSellerApiClientConfig,
): AcquisitionSellerApi {
  const baseUrl = config.baseUrl.replace(/\/+$/, '')
  const fetchImpl = config.fetch ?? globalThis.fetch.bind(globalThis)

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetchImpl(`${baseUrl}${path}`, {
      method,
      credentials: 'include',
      headers: body != null ? { 'Content-Type': 'application/json' } : undefined,
      body: body != null ? JSON.stringify(body) : undefined,
    })
    if (res.status === 204) return undefined as T
    const text = await res.text()
    if (!res.ok) {
      let message = 'Request failed'
      try {
        const parsed = parseProblemBody(JSON.parse(text) as unknown)
        if (parsed?.detail != null) message = parsed.detail
        else if (parsed?.title != null) message = parsed.title
      } catch {
        if (text.length > 0) message = text.slice(0, 200)
      }
      throw new AcquisitionSellerApiError(message, res.status)
    }
    if (!text.length) return undefined as T
    return JSON.parse(text) as T
  }

  return {
    claim: (token) => request('POST', '/acq/claim', { token }),
    getDeal: () => request('GET', '/acq/deal'),
    patchDeal: (body) => request('PATCH', '/acq/deal', body),
    logout: () => request('POST', '/acq/logout'),
  }
}
