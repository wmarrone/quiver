import type {
  AuthDomainEligibleOrgsResponse,
  CreateUserOrgMembershipRequest,
  CreateUserRequest,
  EnsureUserFromEhrUserRequest,
  InviteAuthDomainsResponse,
  PatchUserOrgMembershipRequest,
  PatchUserRequest,
  SetUserHomeOrgRequest,
  UserOrgMembershipListResponse,
  UserOrgMembershipResponse,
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
  ensureFromEhrUser(body: EnsureUserFromEhrUserRequest, xOrgContext?: string): Promise<UserResponse>
  inviteFromEhrUser(body: EnsureUserFromEhrUserRequest, xOrgContext?: string): Promise<UserResponse>
  inviteEligibleOrgs(email: string, xOrgContext?: string): Promise<AuthDomainEligibleOrgsResponse>
  inviteDomains(xOrgContext?: string): Promise<InviteAuthDomainsResponse>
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
  }
}
