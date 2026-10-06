import type {
  NoahEsActivityResponse,
  NoahEsActivityWindow,
  NoahEsConnectionResponse,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type NoahEsApi = {
  getConnection(orgSlug: string): Promise<NoahEsConnectionResponse>
  startConnection(orgSlug: string, tenantId: string): Promise<NoahEsConnectionResponse>
  updateConnection(orgSlug: string): Promise<NoahEsConnectionResponse>
  refreshGrant(orgSlug: string): Promise<NoahEsConnectionResponse>
  startHarvest(orgSlug: string): Promise<{ runSlug: string }>
  getEventActivity(
    orgSlug: string,
    query?: { window?: NoahEsActivityWindow; cursor?: string },
  ): Promise<NoahEsActivityResponse>
}

export function createNoahEsApi(client: ApiRequester): NoahEsApi {
  const base = (orgSlug: string) => `/api/orgs/${encodeURIComponent(orgSlug)}/noah-es-connection`
  return {
    getConnection(orgSlug) {
      return client.request<NoahEsConnectionResponse>('GET', base(orgSlug))
    },
    startConnection(orgSlug, tenantId) {
      return client.request<NoahEsConnectionResponse>('POST', `${base(orgSlug)}/app-connection`, {
        body: { tenantId },
      })
    },
    updateConnection(orgSlug) {
      return client.request<NoahEsConnectionResponse>(
        'POST',
        `${base(orgSlug)}/app-connection-update`,
      )
    },
    refreshGrant(orgSlug) {
      return client.request<NoahEsConnectionResponse>('POST', `${base(orgSlug)}/grant-refresh`)
    },
    startHarvest(orgSlug) {
      return client.request<{ runSlug: string }>('POST', `${base(orgSlug)}/harvest`)
    },
    getEventActivity(orgSlug, query) {
      return client.request<NoahEsActivityResponse>('GET', `${base(orgSlug)}/activity`, {
        query: {
          window: query?.window,
          cursor: query?.cursor,
        },
      })
    },
  }
}
