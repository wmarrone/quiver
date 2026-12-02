import type { NonclinicalScopeKey } from '../nonclinicalScopes.js'

export type UserOrgMembershipResponse = {
  orgId: number
  orgSlug: string
  orgName: string
  orgType: number
  isPracticeGroup: boolean
  isAdmin: boolean
  isProvider: boolean
  nonclinicalScope: NonclinicalScopeKey
  operatingUnitSlugs: string[]
  createdAt: string
  updatedAt: string
  deactivatedAt: string | null
}

export type UserOrgMembershipListResponse = {
  memberships: UserOrgMembershipResponse[]
}

export type MyOrgMembershipResponse = {
  orgId: number
  orgSlug: string
  orgName: string
  orgType: number
  isPracticeGroup: boolean
  isAdmin: boolean
  isProvider: boolean
  /** `EHR_SYSTEMS` code when this org is bound to an EHR instance; otherwise null. */
  ehrSystem: number | null
  /** Vendor practice / tenant id; null when unset. */
  ehrPracticeId: string | null
}

export type MyOrgsResponse = {
  orgs: MyOrgMembershipResponse[]
}

export type SetActiveOrgRequest = {
  orgSlug: string
}

export type CreateUserOrgMembershipRequest = {
  orgSlug: string
  isAdmin?: boolean
  isProvider?: boolean
  nonclinicalScope?: NonclinicalScopeKey
  operatingUnitSlugs?: string[]
}

export type PatchUserOrgMembershipRequest = {
  isAdmin?: boolean
  isProvider?: boolean
  nonclinicalScope?: NonclinicalScopeKey
  operatingUnitSlugs?: string[]
}
