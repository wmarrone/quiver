/** HTTP API DTOs for `/api/orgs` (shared with clients). */
export type OrgResponse = {
  id: number
  slug: string
  name: string
  type: number
  isHipaaCe: boolean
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
}

export type CreateOrgRequest = {
  name: string
  type: number
  slug?: string
  isHipaaCe?: boolean
  isPracticeGroup?: boolean
}

export type PatchOrgRequest = {
  name?: string
  type?: number
  slug?: string
  isHipaaCe?: boolean
  isPracticeGroup?: boolean
  /** Set to `null` to reactivate a deactivated organization. */
  deactivatedAt?: string | null
}
