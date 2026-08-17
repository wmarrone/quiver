/** HTTP API DTOs for `/api/operating-units`. */

export type OperatingUnitKind = 'leaf' | 'group'

export type OperatingUnitMemberLeaf = {
  slug: string
  name: string
  ownerOrgSlug: string
  ownerName: string
}

export type OperatingUnitMemberLocation = {
  slug: string
  name: string
  ownerOrgSlug: string
  ownerName: string
}

export type OperatingUnitResponse = {
  id: number
  slug: string
  orgId: number
  /** Owning practice or practice-group Network slug. */
  ownerOrgSlug: string
  /** Owning org display name. */
  ownerName: string
  name: string
  /** Optional short code for imports / displays. */
  code: string | null
  kind: OperatingUnitKind
  memberLeafUnits: OperatingUnitMemberLeaf[]
  memberLocations: OperatingUnitMemberLocation[]
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateOperatingUnitRequest = {
  name: string
  code?: string | null
  /**
   * When operating as a Network, target practice in portfolio scope.
   * Omit on a practice-group Network to create a group unit on that Network.
   */
  ownerPracticeSlug?: string | null
  orgId?: never
}

export type PatchOperatingUnitRequest = {
  name?: string
  code?: string | null
  orgId?: never
}

export type PutOperatingUnitMembersRequest = {
  leafUnitSlugs: string[]
  locationSlugs: string[]
}
