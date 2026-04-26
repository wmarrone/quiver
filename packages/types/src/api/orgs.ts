/** HTTP API DTOs for `/api/orgs` (shared with clients). */
export type OrgResponse = {
  id: number
  slug: string
  name: string
  type: number
  isHipaaCe: boolean
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateOrgRequest = {
  name: string
  type: number
  slug?: string
  isHipaaCe?: boolean
}

export type PatchOrgRequest = {
  name?: string
  type?: number
  slug?: string
  isHipaaCe?: boolean
  /** Set to `null` to reactivate a deactivated organization. */
  deactivatedAt?: string | null
}
