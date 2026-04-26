import type { CreateUserRequest, PatchUserRequest, UserResponse } from '@quiver/types'
import type { ApiRequester } from './client.js'

export type UserListQuery = {
  includeDeactivated?: boolean
  isAdmin?: boolean
  locationId?: number
}

export type UserGetQuery = {
  includeDeactivated?: boolean
}

function ctx(xOrgContext?: string) {
  return xOrgContext != null ? { xOrgContext } : undefined
}

export type UsersApi = {
  list(query?: UserListQuery, xOrgContext?: string): Promise<UserResponse[]>
  create(body: CreateUserRequest, xOrgContext?: string): Promise<UserResponse>
  get(id: number, query?: UserGetQuery, xOrgContext?: string): Promise<UserResponse>
  update(id: number, body: PatchUserRequest, xOrgContext?: string): Promise<UserResponse>
  remove(id: number, xOrgContext?: string): Promise<void>
}

export function createUsersApi(client: ApiRequester): UsersApi {
  return {
    list(query, xOrgContext) {
      return client.request<UserResponse[]>('GET', '/api/users', {
        ...ctx(xOrgContext),
        query: {
          ...(query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : {}),
          ...(query?.isAdmin !== undefined ? { isAdmin: query.isAdmin } : {}),
          ...(query?.locationId != null ? { locationId: query.locationId } : {}),
        },
      })
    },

    create(body, xOrgContext) {
      return client.request<UserResponse>('POST', '/api/users', { ...ctx(xOrgContext), body })
    },

    get(id, query, xOrgContext) {
      return client.request<UserResponse>('GET', `/api/users/${encodeURIComponent(String(id))}`, {
        ...ctx(xOrgContext),
        query:
          query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : undefined,
      })
    },

    update(id, body, xOrgContext) {
      return client.request<UserResponse>('PATCH', `/api/users/${encodeURIComponent(String(id))}`, {
        ...ctx(xOrgContext),
        body,
      })
    },

    remove(id, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/users/${encodeURIComponent(String(id))}`,
        ctx(xOrgContext),
      )
    },
  }
}
