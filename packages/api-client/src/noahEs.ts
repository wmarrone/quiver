import type { NoahEsConnectionResponse, NoahEsMintResponse } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type NoahEsApi = {
  getConnection(orgSlug: string): Promise<NoahEsConnectionResponse>
  mintApprovalLink(orgSlug: string): Promise<NoahEsMintResponse>
  refreshGrant(orgSlug: string): Promise<NoahEsConnectionResponse>
}

export function createNoahEsApi(client: ApiRequester): NoahEsApi {
  const base = (orgSlug: string) => `/api/orgs/${encodeURIComponent(orgSlug)}/noah-es-connection`
  return {
    getConnection(orgSlug) {
      return client.request<NoahEsConnectionResponse>('GET', base(orgSlug))
    },
    mintApprovalLink(orgSlug) {
      return client.request<NoahEsMintResponse>('POST', `${base(orgSlug)}/approval-links`)
    },
    refreshGrant(orgSlug) {
      return client.request<NoahEsConnectionResponse>('POST', `${base(orgSlug)}/grant-refresh`)
    },
  }
}
