import type { EntityStructureKey } from '../entityStructures.js'

/** HTTP API DTOs for `/api/org-profile`. */
export type OrgOperationalProfileResponse = {
  id: number | null
  slug: string | null
  orgId: number
  legalNames: string[]
  dbaNames: string[]
  taxId: string | null
  entityStructure: EntityStructureKey | null
  yearFounded: number | null
  hqAddressLine1: string | null
  hqAddressLine2: string | null
  hqCity: string | null
  hqState: string | null
  hqPostalCode: string | null
  hqCountry: string
  acquisitionDate: string | null
  notes: string | null
  ownerContactSlug: string | null
  /** Display name of the owner contact, read from the stored link. Null when none or unresolved. */
  ownerContactName: string | null
  ownerContactTitle: string | null
  primaryContactSlug: string | null
  /** Display name of the primary contact, read from the stored link. Null when none or unresolved. */
  primaryContactName: string | null
  primaryContactTitle: string | null
  deactivatedAt: string | null
  createdAt: string | null
  updatedAt: string | null
  /** Present only when this PATCH cleared a deactivated profile. */
  reactivated?: true
}

export type PatchOrgOperationalProfileRequest = {
  legalNames?: string[] | null
  dbaNames?: string[] | null
  taxId?: string | null
  entityStructure?: EntityStructureKey | null
  yearFounded?: number | null
  hqAddressLine1?: string | null
  hqAddressLine2?: string | null
  hqCity?: string | null
  hqState?: string | null
  hqPostalCode?: string | null
  hqCountry?: string
  acquisitionDate?: string | null
  notes?: string | null
  ownerContactSlug?: string | null
  primaryContactSlug?: string | null
  /** When operating as a Network, target practice in portfolio scope. */
  ownerPracticeSlug?: string | null
  orgId?: never
}
