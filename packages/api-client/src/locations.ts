import type {
  CreateLocationRequest,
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
  get(id: number, query?: LocationGetQuery, xOrgContext?: string): Promise<LocationResponse>
  update(id: number, body: PatchLocationRequest, xOrgContext?: string): Promise<LocationResponse>
  remove(id: number, xOrgContext?: string): Promise<void>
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

    get(id, query, xOrgContext) {
      return client.request<LocationResponse>(
        'GET',
        `/api/locations/${encodeURIComponent(String(id))}`,
        {
          ...ctx(xOrgContext),
          query:
            query?.includeDeactivated != null
              ? { includeDeactivated: query.includeDeactivated }
              : undefined,
        },
      )
    },

    update(id, body, xOrgContext) {
      return client.request<LocationResponse>(
        'PATCH',
        `/api/locations/${encodeURIComponent(String(id))}`,
        { ...ctx(xOrgContext), body },
      )
    },

    remove(id, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/locations/${encodeURIComponent(String(id))}`,
        ctx(xOrgContext),
      )
    },
  }
}
