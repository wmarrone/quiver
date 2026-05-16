/** HTTP API DTOs for `/api/orgs` (shared with clients). */
export type OrgResponse = {
  id: number
  slug: string
  name: string
  type: number
  isHipaaCe: boolean
  /**
   * When true, this Network org represents a single legal practice that operates on multiple EHR
   * instances. The SPA renders it with a practice-style indicator rather than a generic network tile.
   * Only meaningful for Network-typed orgs; always false for other org types.
   */
  representsPracticeBusiness: boolean
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateOrgRequest = {
  name: string
  type: number
  slug?: string
  isHipaaCe?: boolean
  representsPracticeBusiness?: boolean
}

export type PatchOrgRequest = {
  name?: string
  type?: number
  slug?: string
  isHipaaCe?: boolean
  representsPracticeBusiness?: boolean
  /** Set to `null` to reactivate a deactivated organization. */
  deactivatedAt?: string | null
}
