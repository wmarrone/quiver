import type { LicenseStatusKey } from '../licenseStatuses.js'
import type { LicenseTypeKey } from '../licenseTypes.js'
import type { OpsScopeKey } from '../opsScopes.js'

/** HTTP API DTOs for `/api/ops-licenses`. */
export type OpsLicenseResponse = {
  id: number
  slug: string
  orgId: number
  /** Owning org slug (practice or network). */
  ownerOrgSlug: string
  /** Owning org display name. */
  ownerName: string
  scope: OpsScopeKey
  /** Set when scope=location; null when scope=practice or network. */
  locationSlug: string | null
  /** Null when the stored code is not in the catalog. See `licenseTypeUnknown`. */
  licenseType: LicenseTypeKey | null
  /** `Unknown (code N)` when `licenseType` is null. Null when the type is known. */
  licenseTypeUnknown: string | null
  issuingAuthority: string | null
  licenseNumber: string
  issuedDate: string | null
  expirationDate: string | null
  renewalDate: string | null
  status: LicenseStatusKey | null
  contactSlug: string | null
  /**
   * Linked contact's display name, read from the stored link so a rolled-up license can name a
   * contact outside the caller's contact list. Null when no contact or unresolved.
   */
  contactName: string | null
  contactTitle: string | null
  /** True when the linked contact is deactivated. False when there is no contact. */
  contactDeactivated: boolean
  portalUrl: string | null
  notes: string | null
  /** Practice-scope applies-to locations; empty = all. Always empty when scope=location or network. */
  appliesToLocationSlugs: string[]
  /** Network-scope applies-to practices; empty = all portfolio practices. Always empty when scope≠network. */
  appliesToPracticeSlugs: string[]
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateOpsLicenseRequest = {
  scope: OpsScopeKey
  /**
   * Target practice when creating location/practice-scoped rows from a network context.
   * Omit (or null) when the effective org is itself the owner (practice home, or network-wide).
   */
  ownerPracticeSlug?: string | null
  locationSlug?: string | null
  licenseType: LicenseTypeKey
  issuingAuthority?: string | null
  licenseNumber: string
  issuedDate?: string | null
  expirationDate?: string | null
  renewalDate?: string | null
  status?: LicenseStatusKey | null
  contactSlug?: string | null
  portalUrl?: string | null
  notes?: string | null
  appliesToLocationSlugs?: string[]
  appliesToPracticeSlugs?: string[]
  orgId?: never
}

export type PatchOpsLicenseRequest = {
  scope?: OpsScopeKey
  ownerPracticeSlug?: string | null
  locationSlug?: string | null
  licenseType?: LicenseTypeKey
  issuingAuthority?: string | null
  licenseNumber?: string
  issuedDate?: string | null
  expirationDate?: string | null
  renewalDate?: string | null
  status?: LicenseStatusKey | null
  contactSlug?: string | null
  portalUrl?: string | null
  notes?: string | null
  appliesToLocationSlugs?: string[]
  appliesToPracticeSlugs?: string[]
  orgId?: never
}
