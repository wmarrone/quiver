import type {
  CreateLocationRequest,
  ImportBatchResponse,
  LocationImportRequest,
  LocationResponse,
  LocationType,
  PatchLocationRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type LocationListQuery = {
  includeDeactivated?: boolean
  type?: LocationType
}

export type LocationGetQuery = {
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type LocationsApi = {
  list(query?: LocationListQuery, xOrgContext?: string): Promise<LocationResponse[]>
  create(body: CreateLocationRequest, xOrgContext?: string): Promise<LocationResponse>
  get(slug: string, query?: LocationGetQuery, xOrgContext?: string): Promise<LocationResponse>
  update(slug: string, body: PatchLocationRequest, xOrgContext?: string): Promise<LocationResponse>
  remove(slug: string, xOrgContext?: string): Promise<void>
  importBulk(body: LocationImportRequest, xOrgContext?: string): Promise<ImportBatchResponse>
}

export function createLocationsApi(client: ApiRequester): LocationsApi {
  return {
    list(query, xOrgContext) {
      return client.request<LocationResponse[]>('GET', '/api/locations', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
          ...(query?.type != null ? { type: query.type } : {}),
        },
      })
    },

    create(body, xOrgContext) {
      return client.request<LocationResponse>('POST', '/api/locations', {
        ...ctx(xOrgContext),
        body,
      })
    },

    get(slug, query, xOrgContext) {
      return client.request<LocationResponse>('GET', `/api/locations/${encodeURIComponent(slug)}`, {
        ...ctx(xOrgContext),
        query:
          query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : undefined,
      })
    },

    update(slug, body, xOrgContext) {
      return client.request<LocationResponse>(
        'PATCH',
        `/api/locations/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },

    remove(slug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/locations/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },

    importBulk(body, xOrgContext) {
      return client.request<ImportBatchResponse>('POST', '/api/locations/import', {
        ...ctx(xOrgContext),
        body,
      })
    },
  }
}
