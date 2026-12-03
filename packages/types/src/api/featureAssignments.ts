import type { FeatureDenyReason } from '../featureAccessDecisions.js'
import type { FeatureKey } from '../featureCatalog.js'
import type { NonclinicalScopeKey } from '../nonclinicalScopes.js'
import type { RoleKey } from '../userRoles.js'

export const FEATURE_ASSIGNMENT_REASON_CODES = [
  'role_responsibility',
  'project_support',
  'temporary_coverage',
  'onboarding',
  'delegated_admin',
  'other',
] as const

export type FeatureAssignmentReasonCode = (typeof FEATURE_ASSIGNMENT_REASON_CODES)[number]

export const FEATURE_ASSIGNMENT_REASON_LABELS: Readonly<
  Record<FeatureAssignmentReasonCode, string>
> = {
  role_responsibility: 'Role responsibility',
  project_support: 'Project support',
  temporary_coverage: 'Temporary coverage',
  onboarding: 'Onboarding',
  delegated_admin: 'Delegated admin',
  other: 'Other',
}

export const FEATURE_ASSIGNMENT_CHANNELS = ['web', 'assistant', 'system'] as const
export type FeatureAssignmentChannel = (typeof FEATURE_ASSIGNMENT_CHANNELS)[number]

export const FEATURE_ASSIGNMENT_REVOKE_CHANNELS = ['web', 'assistant', 'system'] as const
export type FeatureAssignmentRevokeChannel = (typeof FEATURE_ASSIGNMENT_REVOKE_CHANNELS)[number]

export type NamedSlugRef = {
  slug: string
  name: string
}

export type FeatureAssignmentActorRef = {
  slug: string
  name: string
}

export type FeatureAssignmentResponse = {
  slug: string
  userSlug: string
  orgSlug: string
  featureKey: FeatureKey
  allPractices: boolean
  practices: NamedSlugRef[]
  reasonCode: FeatureAssignmentReasonCode
  note: string | null
  grantedBy: FeatureAssignmentActorRef | null
  grantedAt: string
  grantedVia: FeatureAssignmentChannel
  revokedAt: string | null
  revokedBy: FeatureAssignmentActorRef | null
  revokedVia: FeatureAssignmentRevokeChannel | null
}

export type MembershipFeatureAssignmentsResponse = {
  userSlug: string
  orgSlug: string
  orgName: string
  assignments: FeatureAssignmentResponse[]
  networkPractices: NamedSlugRef[]
  eligibleFeatureKeys: FeatureKey[]
  /**
   * `practice-list` on a Network or practice group, including when that org has no
   * active practices. `whole-organization` on every other hat. The UI renders from
   * this field and does not infer the shape from an empty practice list.
   */
  assignmentScope: 'practice-list' | 'whole-organization'
}

export type CreateFeatureAssignmentRequest = {
  featureKey: FeatureKey
  practices: 'all' | string[]
  reasonCode: FeatureAssignmentReasonCode
  note?: string | null
}

export type PatchFeatureAssignmentRequest = {
  practices: 'all' | string[]
}

export const ACCESS_VISIBILITY_PLAIN_REASONS = [
  'granted by role',
  'granted by assignment',
  'not assigned',
  'practice not assigned',
  'role not eligible',
  'not granted to the role',
  'PHI restricted',
  'not applicable to this org type',
] as const

export type AccessVisibilityPlainReason = (typeof ACCESS_VISIBILITY_PLAIN_REASONS)[number]

export type UserAccessAssignmentDetail = {
  slug: string
  allPractices: boolean
  practices: NamedSlugRef[]
  scopeLabel: string
  reasonCode: FeatureAssignmentReasonCode
  grantedBy: FeatureAssignmentActorRef | null
  grantedAt: string
  grantedVia: FeatureAssignmentChannel
}

export type UserAccessFeatureEntry = {
  featureKey: FeatureKey
  label: string
  granted: boolean
  reason?: FeatureDenyReason
  plainReason: AccessVisibilityPlainReason
  assignment?: UserAccessAssignmentDetail
}

export type UserAccessHatNonclinicalScope = {
  scope: NonclinicalScopeKey | 'unrestricted'
  operatingUnits: NamedSlugRef[]
}

export type UserAccessHatEntry = {
  org: {
    slug: string
    name: string
    type: number
    isPracticeGroup: boolean
  }
  isHomeOrg: boolean
  isAdmin: boolean
  isProvider: boolean
  roleKeys: RoleKey[]
  roleLabel: string
  nonclinicalScope: UserAccessHatNonclinicalScope
  features: UserAccessFeatureEntry[]
}

export type UserAccessResponse = {
  userSlug: string
  displayName: string
  email: string
  hats: UserAccessHatEntry[]
}

export type OrgFeatureHolderSource = 'role' | 'assignment'

export type OrgFeatureHolderItem = {
  userSlug: string
  displayName: string
  email: string
  roleKeys: RoleKey[]
  roleLabel: string
  source: OrgFeatureHolderSource
  allPractices: boolean
  practices: NamedSlugRef[]
  assignmentSlug: string | null
}

export type OrgMemberFeatureSummaryItem = {
  userSlug: string
  displayName: string
  email: string
  roleKeys: RoleKey[]
  roleLabel: string
  grantedFeatures: {
    featureKey: FeatureKey
    source: OrgFeatureHolderSource
    allPractices: boolean
    practices: NamedSlugRef[]
  }[]
}

export type OrgFeatureHoldersResponse = {
  orgSlug: string
  orgName: string
  orgType: number
  isPracticeGroup: boolean
  featureKey: FeatureKey | null
  practiceSlug: string | null
  holders: OrgFeatureHolderItem[]
  members?: OrgMemberFeatureSummaryItem[]
  countsByFeature: Record<string, number>
  /** Active practices in scope when the target org is a regular Network. */
  networkPractices?: NamedSlugRef[]
}

export type UserAccessHistoryItem = {
  id: string
  action: string
  createdAt: string
  orgSlug: string | null
  orgName: string | null
  actorUserSlug: string | null
  actorName: string | null
  channel: 'web' | 'assistant' | 'system'
  details: Record<string, unknown>
}

export type UserAccessHistoryResponse = {
  userSlug: string
  items: UserAccessHistoryItem[]
  nextCursor: string | null
}

/**
 * Minimal VCP planner bind target row.
 * Numeric `id` and `orgId` mirror the existing `LocationResponse` / `OperatingUnitResponse`
 * contract used by `VcpPlanNode.locationId` / `operatingUnitId` binding mutations, while all
 * public routes remain slug-addressed (QVR-176 ADR-0021).
 */
export type VcpBindTargetLocation = {
  id: number
  slug: string
  orgId: number
  ownerOrgSlug: string
  ownerName: string
  name: string
}

/**
 * Minimal VCP planner operating-unit bind target row (see `VcpBindTargetLocation`).
 */
export type VcpBindTargetOperatingUnit = {
  id: number
  slug: string
  orgId: number
  ownerOrgSlug: string
  ownerName: string
  name: string
}

export type VcpBindTargetsResponse = {
  locations: VcpBindTargetLocation[]
  operatingUnits: VcpBindTargetOperatingUnit[]
}

/**
 * Minimal work-location picker option for user administration (`GET /api/users/location-options`).
 * Numeric `id` mirrors `UserResponse.locationIds` / `CreateUserRequest.locationIds` while `slug`
 * remains the public identifier, decoupling user-admin work-location pickers from IWMS
 * `operational.facilities.manage` (`GET /api/locations`).
 */
export type UserWorkLocationOption = {
  id: number
  slug: string
  name: string
  deactivatedAt: string | null
}
