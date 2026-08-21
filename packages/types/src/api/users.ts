/** HTTP API DTOs for `/api/users`. */
import type { NonclinicalScopeKey } from '../nonclinicalScopes.js'
import type { UserProvisioningStatusKey } from '../userProvisioningStatuses.js'

export type UserResponse = {
  id: number
  slug: string
  email: string | null
  firstName: string
  lastName: string
  orgId: number
  isAdmin: boolean
  /** Clinical provider (Audiology / ENT practice only). */
  isProvider: boolean
  cognitoSub: string | null
  provisioningStatus: UserProvisioningStatusKey
  /** Linked EHR staff slug in the effective org, when membership.cdr_ehr_user_id is set. */
  ehrUserSlug: string | null
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
  locationIds: number[]
  /** Non-clinical access grant on the membership in the effective org. */
  nonclinicalScope: NonclinicalScopeKey
  /** Granted operating-unit slugs when `nonclinicalScope` is `units`; otherwise empty. */
  operatingUnitSlugs: string[]
}

export type CreateUserRequest = {
  email: string
  isAdmin: boolean
  /** Only meaningful for practice orgs; ignored or rejected elsewhere. */
  isProvider?: boolean
  locationIds: number[]
  /** Defaults to `none` (fail-closed). Ignored for non-practice orgs. */
  nonclinicalScope?: NonclinicalScopeKey
  /** Required when `nonclinicalScope` is `units`. */
  operatingUnitSlugs?: string[]
  /** Rejected with 400 if present and not equal to effective org (use header context instead). */
  orgId?: number
}

export type PatchUserRequest = {
  email?: string
  firstName?: string
  lastName?: string
  isAdmin?: boolean
  isProvider?: boolean
  locationIds?: number[]
  nonclinicalScope?: NonclinicalScopeKey
  operatingUnitSlugs?: string[]
  cognitoSub?: never
  orgId?: never
}

export type EnsureUserFromEhrUserRequest = {
  ehrUserSlug: string
}

/** PUT /api/users/:slug/home-org — platform operator only. */
export type SetUserHomeOrgRequest = {
  orgSlug: string
}
