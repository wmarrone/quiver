import type {
  GuestClaimRequest,
  GuestClaimResponse,
  GuestItemDetailResponse,
  GuestPacketResponse,
  GuestSaveResponseRequest,
  GuestStartEmailOtpResponse,
  GuestVerifyRequest,
} from '@quiver/types'

/** Guest API client interface — implemented by delivery apps (FEAT-41/42). */
export type GuestApi = {
  claim(body: GuestClaimRequest): Promise<GuestClaimResponse>
  startEmailOtp(): Promise<GuestStartEmailOtpResponse>
  verify(body: GuestVerifyRequest): Promise<{ verified: boolean }>
  getPacket(): Promise<GuestPacketResponse>
  getItem(itemId: number): Promise<GuestItemDetailResponse>
  saveResponse(itemId: number, body: GuestSaveResponseRequest): Promise<{ saved: boolean }>
  submitItem(itemId: number): Promise<{ submitted: boolean; packetComplete: boolean }>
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
      throw new Error(text.slice(0, 200) || res.statusText)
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
    submitItem: (itemId) => request('POST', `/guest/items/${itemId}/submit`),
    logout: () => request('POST', '/guest/logout'),
  }
}
