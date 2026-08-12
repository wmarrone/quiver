/** HTTP API DTOs for `/api/operating-units`. */
export type OperatingUnitResponse = {
  id: number
  slug: string
  orgId: number
  /** Owning practice org slug (for aggregated network lists). */
  ownerOrgSlug: string
  /** Owning practice display name. */
  ownerName: string
  name: string
  /** Optional short code for imports / displays. */
  code: string | null
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateOperatingUnitRequest = {
  name: string
  code?: string | null
  /** When operating as a Network, target practice in portfolio scope. */
  ownerPracticeSlug?: string | null
  orgId?: never
}

export type PatchOperatingUnitRequest = {
  name?: string
  code?: string | null
  orgId?: never
}
