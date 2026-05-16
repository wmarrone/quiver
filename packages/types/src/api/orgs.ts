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
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateOrgRequest = {
  name: string
  type: number
  slug?: string
  isHipaaCe?: boolean
  ehrSystem?: number
  ehrPracticeId?: string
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
  /** Set to `null` to reactivate a deactivated organization. */
  deactivatedAt?: string | null
}
