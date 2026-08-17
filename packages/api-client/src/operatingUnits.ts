import type {
  CreateOperatingUnitRequest,
  OperatingUnitResponse,
  PatchOperatingUnitRequest,
  PutOperatingUnitMembersRequest,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type OperatingUnitListQuery = {
  includeDeactivated?: boolean
}

export type OperatingUnitGetQuery = {
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type OperatingUnitsApi = {
  list(query?: OperatingUnitListQuery, xOrgContext?: string): Promise<OperatingUnitResponse[]>
  create(body: CreateOperatingUnitRequest, xOrgContext?: string): Promise<OperatingUnitResponse>
  get(
    slug: string,
    query?: OperatingUnitGetQuery,
    xOrgContext?: string,
  ): Promise<OperatingUnitResponse>
  update(
    slug: string,
    body: PatchOperatingUnitRequest,
    xOrgContext?: string,
  ): Promise<OperatingUnitResponse>
  replaceMembers(
    slug: string,
    body: PutOperatingUnitMembersRequest,
    xOrgContext?: string,
  ): Promise<OperatingUnitResponse>
  remove(slug: string, xOrgContext?: string): Promise<void>
}

export function createOperatingUnitsApi(client: ApiRequester): OperatingUnitsApi {
  return {
    list(query, xOrgContext) {
      return client.request<OperatingUnitResponse[]>('GET', '/api/operating-units', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
        },
      })
    },

    create(body, xOrgContext) {
      return client.request<OperatingUnitResponse>('POST', '/api/operating-units', {
        ...ctx(xOrgContext),
        body,
      })
    },

    get(slug, query, xOrgContext) {
      return client.request<OperatingUnitResponse>(
        'GET',
        `/api/operating-units/${encodeURIComponent(slug)}`,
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
      return client.request<OperatingUnitResponse>(
        'PATCH',
        `/api/operating-units/${encodeURIComponent(slug)}`,
        { ...ctx(xOrgContext), body },
      )
    },

    replaceMembers(slug, body, xOrgContext) {
      return client.request<OperatingUnitResponse>(
        'PUT',
        `/api/operating-units/${encodeURIComponent(slug)}/members`,
        { ...ctx(xOrgContext), body },
      )
    },

    remove(slug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/operating-units/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },
  }
}
