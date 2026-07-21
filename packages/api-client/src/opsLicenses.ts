import type {
  CreateOpsLicenseRequest,
  OpsLicenseResponse,
  PatchOpsLicenseRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type OpsLicenseListQuery = {
  includeDeactivated?: boolean
}

export type OpsLicenseGetQuery = {
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type OpsLicensesApi = {
  list(query?: OpsLicenseListQuery, xOrgContext?: string): Promise<OpsLicenseResponse[]>
  create(body: CreateOpsLicenseRequest, xOrgContext?: string): Promise<OpsLicenseResponse>
  get(slug: string, query?: OpsLicenseGetQuery, xOrgContext?: string): Promise<OpsLicenseResponse>
  update(
    slug: string,
    body: PatchOpsLicenseRequest,
    xOrgContext?: string,
  ): Promise<OpsLicenseResponse>
  remove(slug: string, xOrgContext?: string): Promise<void>
}

export function createOpsLicensesApi(client: ApiRequester): OpsLicensesApi {
  return {
    list(query, xOrgContext) {
      return client.request<OpsLicenseResponse[]>('GET', '/api/ops-licenses', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
        },
      })
    },

    create(body, xOrgContext) {
      return client.request<OpsLicenseResponse>('POST', '/api/ops-licenses', {
        ...ctx(xOrgContext),
        body,
      })
    },

    get(slug, query, xOrgContext) {
      return client.request<OpsLicenseResponse>(
        'GET',
        `/api/ops-licenses/${encodeURIComponent(slug)}`,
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
      return client.request<OpsLicenseResponse>(
        'PATCH',
        `/api/ops-licenses/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },

    remove(slug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/ops-licenses/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },
  }
}
