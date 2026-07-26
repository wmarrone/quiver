import type {
  CreateVendorContractRequest,
  PatchVendorContractRequest,
  VendorContractResponse,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type VendorContractListQuery = {
  includeDeactivated?: boolean
}

export type VendorContractGetQuery = {
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type VendorContractsApi = {
  list(query?: VendorContractListQuery, xOrgContext?: string): Promise<VendorContractResponse[]>
  create(body: CreateVendorContractRequest, xOrgContext?: string): Promise<VendorContractResponse>
  get(
    slug: string,
    query?: VendorContractGetQuery,
    xOrgContext?: string,
  ): Promise<VendorContractResponse>
  update(
    slug: string,
    body: PatchVendorContractRequest,
    xOrgContext?: string,
  ): Promise<VendorContractResponse>
  remove(slug: string, xOrgContext?: string): Promise<void>
}

export function createVendorContractsApi(client: ApiRequester): VendorContractsApi {
  return {
    list(query, xOrgContext) {
      return client.request<VendorContractResponse[]>('GET', '/api/vendor-contracts', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
        },
      })
    },

    create(body, xOrgContext) {
      return client.request<VendorContractResponse>('POST', '/api/vendor-contracts', {
        ...ctx(xOrgContext),
        body,
      })
    },

    get(slug, query, xOrgContext) {
      return client.request<VendorContractResponse>(
        'GET',
        `/api/vendor-contracts/${encodeURIComponent(slug)}`,
        {
          ...ctx(xOrgContext),
          query:
            query?.includeDeactivated != null
              ? { includeDeactivated: query.includeDeactivated }
              : undefined,
        },
      )
    },

    update(slug, body, xOrgContext) {
      return client.request<VendorContractResponse>(
        'PATCH',
        `/api/vendor-contracts/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },

    remove(slug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/vendor-contracts/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },
  }
}
