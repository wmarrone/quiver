/** HTTP API DTOs for `/api/location-tags`. */
export type LocationTagResponse = {
  id: number
  slug: string
  orgId: number
  /** Owning practice org slug (for aggregated network lists). */
  ownerOrgSlug: string
  /** Owning practice display name. */
  ownerName: string
  name: string
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateLocationTagRequest = {
  name: string
  /** When operating as a Network, target practice in portfolio scope. */
  ownerPracticeSlug?: string | null
  orgId?: never
}

export type PatchLocationTagRequest = {
  name?: string
  orgId?: never
}
