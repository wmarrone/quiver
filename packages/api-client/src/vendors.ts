import type { CreateVendorRequest, PatchVendorRequest, VendorResponse } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type VendorListQuery = {
  includeDeactivated?: boolean
}

export type VendorGetQuery = {
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type VendorsApi = {
  list(query?: VendorListQuery, xOrgContext?: string): Promise<VendorResponse[]>
  create(body: CreateVendorRequest, xOrgContext?: string): Promise<VendorResponse>
  get(slug: string, query?: VendorGetQuery, xOrgContext?: string): Promise<VendorResponse>
  update(slug: string, body: PatchVendorRequest, xOrgContext?: string): Promise<VendorResponse>
  remove(slug: string, xOrgContext?: string): Promise<void>
}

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

    create(body, xOrgContext) {
      return client.request<VendorResponse>('POST', '/api/vendors', {
        ...ctx(xOrgContext),
        body,
      })
    },

    get(slug, query, xOrgContext) {
      return client.request<VendorResponse>('GET', `/api/vendors/${encodeURIComponent(slug)}`, {
        ...ctx(xOrgContext),
        query:
          query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : undefined,
      })
    },

    update(slug, body, xOrgContext) {
      return client.request<VendorResponse>('PATCH', `/api/vendors/${encodeURIComponent(slug)}`, {
        ...ctx(xOrgContext),
        body,
      })
    },

    remove(slug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/vendors/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },
  }
}
