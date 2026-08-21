import type { UserProvisioningStatusKey } from '../userProvisioningStatuses.js'

export type AuthDomainMembershipResponse = {
  orgId: number
  orgSlug: string
  orgName: string
  isOwner: boolean
  jitEnabled: boolean
  isPrimaryForJit: boolean
  createdAt: string
}

export type AuthDomainMembershipListResponse = {
  memberships: AuthDomainMembershipResponse[]
}

export type CreateAuthDomainMembershipRequest = {
  orgSlug: string
  jitEnabled?: boolean
  isPrimaryForJit?: boolean
}

export type PatchAuthDomainMembershipRequest = {
  jitEnabled?: boolean
  isPrimaryForJit?: boolean
}

export type AuthDomainEligibleOrgResponse = {
  orgId: number
  orgSlug: string
  orgName: string
  isOwner: boolean
  isPrimaryForJit: boolean
}

export type AuthDomainEligibleOrgsResponse = {
  orgs: AuthDomainEligibleOrgResponse[]
}

export type InviteAuthDomainResponse = {
  domain: string
}

export type InviteAuthDomainsResponse = {
  domains: InviteAuthDomainResponse[]
}

export type AuthDomainUserMembership = {
  orgSlug: string
  orgName: string
}

export type AuthDomainUserResponse = {
  slug: string
  email: string | null
  firstName: string
  lastName: string
  provisioningStatus: UserProvisioningStatusKey
  deactivatedAt: string | null
  /** Null only when the home org row is missing — the user is unreachable from an org route. */
  homeOrgSlug: string | null
  homeOrgName: string | null
  /** False when home org is not a co-tenant of this auth domain (drift). */
  homeOrgAffiliated: boolean
  memberships: AuthDomainUserMembership[]
}

export type AuthDomainUserListResponse = {
  users: AuthDomainUserResponse[]
}
