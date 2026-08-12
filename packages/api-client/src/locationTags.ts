import type {
  CreateLocationTagRequest,
  LocationTagResponse,
  PatchLocationTagRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type LocationTagListQuery = {
  includeDeactivated?: boolean
}

export type LocationTagGetQuery = {
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type LocationTagsApi = {
  list(query?: LocationTagListQuery, xOrgContext?: string): Promise<LocationTagResponse[]>
  create(body: CreateLocationTagRequest, xOrgContext?: string): Promise<LocationTagResponse>
  get(
    slug: string,
    query?: LocationTagGetQuery,
    xOrgContext?: string,
  ): Promise<LocationTagResponse>
  update(
    slug: string,
    body: PatchLocationTagRequest,
    xOrgContext?: string,
  ): Promise<LocationTagResponse>
  remove(slug: string, xOrgContext?: string): Promise<void>
}

export function createLocationTagsApi(client: ApiRequester): LocationTagsApi {
  return {
    list(query, xOrgContext) {
      return client.request<LocationTagResponse[]>('GET', '/api/location-tags', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
        },
      })
    },

    create(body, xOrgContext) {
      return client.request<LocationTagResponse>('POST', '/api/location-tags', {
        ...ctx(xOrgContext),
        body,
      })
    },

    get(slug, query, xOrgContext) {
      return client.request<LocationTagResponse>(
        'GET',
        `/api/location-tags/${encodeURIComponent(slug)}`,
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
      return client.request<LocationTagResponse>(
        'PATCH',
        `/api/location-tags/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },

    remove(slug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/location-tags/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },
  }
}
