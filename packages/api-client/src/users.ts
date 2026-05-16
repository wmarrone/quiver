import type {
  AuthDomainEligibleOrgsResponse,
  CreateUserRequest,
  PatchUserRequest,
  UserResponse,
} from '@quiver/types'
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
  get(slug: string, query?: UserGetQuery, xOrgContext?: string): Promise<UserResponse>
  update(slug: string, body: PatchUserRequest, xOrgContext?: string): Promise<UserResponse>
  remove(slug: string, xOrgContext?: string): Promise<void>
  inviteEligibleOrgs(email: string, xOrgContext?: string): Promise<AuthDomainEligibleOrgsResponse>
}

export function createUsersApi(client: ApiRequester): UsersApi {
  return {
    inviteEligibleOrgs(email, xOrgContext) {
      return client.request<AuthDomainEligibleOrgsResponse>(
        'GET',
        '/api/users/invite-eligible-orgs',
        {
          ...ctx(xOrgContext),
          query: { email },
        },
      )
    },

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

    get(slug, query, xOrgContext) {
      return client.request<UserResponse>('GET', `/api/users/${encodeURIComponent(slug)}`, {
        ...ctx(xOrgContext),
        query:
          query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : undefined,
      })
    },

    update(slug, body, xOrgContext) {
      return client.request<UserResponse>('PATCH', `/api/users/${encodeURIComponent(slug)}`, {
        ...ctx(xOrgContext),
        body,
      })
    },

    remove(slug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/users/${encodeURIComponent(slug)}`,
        ctx(xOrgContext),
      )
    },
  }
}
