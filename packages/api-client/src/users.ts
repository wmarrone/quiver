import {
  userAccessHistoryResponseSchema,
  userAccessResponseSchema,
  userWorkLocationOptionsResponseSchema,
  type AuthDomainEligibleOrgsResponse,
  type CreateUserOrgMembershipRequest,
  type CreateUserRequest,
  type EnsureUserFromEhrUserRequest,
  type InviteAuthDomainsResponse,
  type PatchUserOrgMembershipRequest,
  type PatchUserRequest,
  type SetUserHomeOrgRequest,
  type UserAccessHistoryResponse,
  type UserAccessResponse,
  type UserOrgMembershipListResponse,
  type UserOrgMembershipResponse,
  type UserResponse,
  type UserWorkLocationOption,
} from '@quiver/types'
import type { ApiRequester } from './client.js'
import { parseWithSchema } from './parseResponse.js'

export type UserListQuery = {
  includeDeactivated?: boolean
  isAdmin?: boolean
  locationId?: number
}

export type UserGetQuery = {
  includeDeactivated?: boolean
}

export type UserAccessQuery = {
  orgSlug?: string
}

export type UserAccessHistoryQuery = {
  orgSlug?: string
  cursor?: string
  limit?: number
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
  ensureFromEhrUser(body: EnsureUserFromEhrUserRequest, xOrgContext?: string): Promise<UserResponse>
  inviteFromEhrUser(body: EnsureUserFromEhrUserRequest, xOrgContext?: string): Promise<UserResponse>
  inviteEligibleOrgs(email: string, xOrgContext?: string): Promise<AuthDomainEligibleOrgsResponse>
  inviteDomains(xOrgContext?: string): Promise<InviteAuthDomainsResponse>
  listLocationOptions(
    query?: { includeDeactivated?: boolean },
    xOrgContext?: string,
  ): Promise<UserWorkLocationOption[]>
  listMemberships(userSlug: string, xOrgContext?: string): Promise<UserOrgMembershipListResponse>
  createMembership(
    userSlug: string,
    body: CreateUserOrgMembershipRequest,
    xOrgContext?: string,
  ): Promise<UserOrgMembershipResponse>
  patchMembership(
    userSlug: string,
    orgSlug: string,
    body: PatchUserOrgMembershipRequest,
    xOrgContext?: string,
  ): Promise<UserOrgMembershipResponse>
  removeMembership(userSlug: string, orgSlug: string, xOrgContext?: string): Promise<void>
  grantPracticeWide(xOrgContext?: string): Promise<{ updated: number }>
  setHomeOrg(slug: string, body: SetUserHomeOrgRequest, xOrgContext?: string): Promise<UserResponse>
  getAccess(
    userSlug: string,
    query?: UserAccessQuery,
    xOrgContext?: string,
  ): Promise<UserAccessResponse>
  getAccessHistory(
    userSlug: string,
    query?: UserAccessHistoryQuery,
    xOrgContext?: string,
  ): Promise<UserAccessHistoryResponse>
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

    inviteDomains(xOrgContext) {
      return client.request<InviteAuthDomainsResponse>('GET', '/api/users/invite-domains', {
        ...ctx(xOrgContext),
      })
    },

    async listLocationOptions(query, xOrgContext) {
      const raw = await client.request<unknown>('GET', '/api/users/location-options', {
        ...ctx(xOrgContext),
        query:
          query?.includeDeactivated != null
            ? { includeDeactivated: query.includeDeactivated }
            : undefined,
      })
      return parseWithSchema(
        userWorkLocationOptionsResponseSchema,
        raw,
        'users.listLocationOptions',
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

    ensureFromEhrUser(body, xOrgContext) {
      return client.request<UserResponse>('POST', '/api/users/from-ehr-user', {
        ...ctx(xOrgContext),
        body,
      })
    },

    inviteFromEhrUser(body, xOrgContext) {
      return client.request<UserResponse>('POST', '/api/users/invite-from-ehr', {
        ...ctx(xOrgContext),
        body,
      })
    },

    listMemberships(userSlug, xOrgContext) {
      return client.request<UserOrgMembershipListResponse>(
        'GET',
        `/api/users/${encodeURIComponent(userSlug)}/memberships`,
        ctx(xOrgContext),
      )
    },

    createMembership(userSlug, body, xOrgContext) {
      return client.request<UserOrgMembershipResponse>(
        'POST',
        `/api/users/${encodeURIComponent(userSlug)}/memberships`,
        { ...ctx(xOrgContext), body },
      )
    },

    patchMembership(userSlug, orgSlug, body, xOrgContext) {
      return client.request<UserOrgMembershipResponse>(
        'PATCH',
        `/api/users/${encodeURIComponent(userSlug)}/memberships/${encodeURIComponent(orgSlug)}`,
        { ...ctx(xOrgContext), body },
      )
    },

    removeMembership(userSlug, orgSlug, xOrgContext) {
      return client.request<undefined>(
        'DELETE',
        `/api/users/${encodeURIComponent(userSlug)}/memberships/${encodeURIComponent(orgSlug)}`,
        ctx(xOrgContext),
      )
    },

    grantPracticeWide(xOrgContext) {
      return client.request<{ updated: number }>('POST', '/api/users/grant-practice-wide', {
        ...ctx(xOrgContext),
      })
    },

    setHomeOrg(slug, body, xOrgContext) {
      return client.request<UserResponse>(
        'PUT',
        `/api/users/${encodeURIComponent(slug)}/home-org`,
        { ...ctx(xOrgContext), body },
      )
    },

    async getAccess(userSlug, query, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/users/${encodeURIComponent(userSlug)}/access`,
        {
          ...ctx(xOrgContext),
          query: query?.orgSlug != null ? { orgSlug: query.orgSlug } : undefined,
        },
      )
      return parseWithSchema(userAccessResponseSchema, raw, 'users.getAccess')
    },

    async getAccessHistory(userSlug, query, xOrgContext) {
      const raw = await client.request<unknown>(
        'GET',
        `/api/users/${encodeURIComponent(userSlug)}/access-history`,
        {
          ...ctx(xOrgContext),
          query: {
            ...(query?.orgSlug != null ? { orgSlug: query.orgSlug } : {}),
            ...(query?.cursor != null ? { cursor: query.cursor } : {}),
            ...(query?.limit != null ? { limit: query.limit } : {}),
          },
        },
      )
      return parseWithSchema(userAccessHistoryResponseSchema, raw, 'users.getAccessHistory')
    },
  }
}
