/** HTTP API DTOs for `/api/orgs` (shared with clients). */
export type OrgResponse = {
  id: number
  slug: string
  name: string
  type: number
  isHipaaCe: boolean
  /** `EHR_SYSTEMS` code when this org is bound to an EHR instance; otherwise null. */
  ehrSystem: number | null
  /** Vendor practice / tenant id (e.g. Suno `practice.id`); null when unset. */
  ehrPracticeId: string | null
  /**
   * When true, this Network org is a practice group: one legal practice operating on multiple EHR
   * instances. The SPA renders it with a practice-group indicator rather than a generic network tile.
   * Only meaningful for Network-typed orgs; always false for other org types.
   */
  isPracticeGroup: boolean
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

/** `GET /api/orgs` list item — includes membership counts not returned by single-org endpoints. */
export type OrgListResponse = OrgResponse & {
  /** Users with an active membership in this org (excludes deactivated users). */
  userCount: number
  /** Active locations in this org (excludes deactivated locations). */
  locationCount: number
}

export type CreateOrgRequest = {
  name: string
  type: number
  slug?: string
  isHipaaCe?: boolean
  ehrSystem?: number
  ehrPracticeId?: string
  isPracticeGroup?: boolean
}

export type AccessFamiliesRequest = {
  clinical: boolean
  financial: boolean
  operational: boolean
}

export type OrgWizardRelatedRole =
  | 'owning_network'
  | 'member_practice'
  | 'parent_network'
  | 'owned_practice'
  | 'owned_group'
  | 'stakeholder_target'
  | 'support_client'

export type CreateOrgFromScenarioRelatedExisting = {
  role: OrgWizardRelatedRole
  orgSlug: string
}

export type CreateOrgFromScenarioRelatedCreate = {
  role: OrgWizardRelatedRole
  create: CreateOrgRequest & { accessFamilies?: AccessFamiliesRequest }
}

export type CreateOrgFromScenarioRelated =
  | CreateOrgFromScenarioRelatedExisting
  | CreateOrgFromScenarioRelatedCreate

export type CreateOrgFromScenarioRequest = {
  scenarioId:
    | 'owned_clinic'
    | 'practice_group'
    | 'network_region'
    | 'partner_vendor'
    | 'investor'
    | 'advanced'
  org: CreateOrgRequest
  accessFamilies?: AccessFamiliesRequest
  related?: CreateOrgFromScenarioRelated[]
  isHipaaBa?: boolean
  /** When set, attach this Network as the parent (Portfolio or Holding) in the same transaction. */
  parentOrgSlug?: string
}

export type CreateOrgFromScenarioResponse = {
  org: OrgResponse
  relatedOrgs: OrgResponse[]
}

export type PatchOrgRequest = {
  name?: string
  type?: number
  slug?: string
  isHipaaCe?: boolean
  /** Set to `null` to clear EHR vendor binding. */
  ehrSystem?: number | null
  /** Set to `null` to clear vendor practice id. */
  ehrPracticeId?: string | null
  isPracticeGroup?: boolean
  /** Set to `null` to reactivate a deactivated organization. */
  deactivatedAt?: string | null
}
