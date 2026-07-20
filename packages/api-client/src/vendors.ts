import type { VendorResponse } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type VendorListQuery = {
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type VendorsApi = {
  list(query?: VendorListQuery, xOrgContext?: string): Promise<VendorResponse[]>
}

/** Minimal vendors client for operational UI selectors. */
export function createVendorsApi(client: ApiRequester): VendorsApi {
  return {
    list(query, xOrgContext) {
      return client.request<VendorResponse[]>('GET', '/api/vendors', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
        },
      })
    },
  }
}
