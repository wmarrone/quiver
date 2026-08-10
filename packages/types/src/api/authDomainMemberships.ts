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
