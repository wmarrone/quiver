import type { LicenseStatusKey } from '../licenseStatuses.js'
import type { LicenseTypeKey } from '../licenseTypes.js'
import type { OpsScopeKey } from '../opsScopes.js'

/** HTTP API DTOs for `/api/ops-licenses`. */
export type OpsLicenseResponse = {
  id: number
  slug: string
  orgId: number
  scope: OpsScopeKey
  /** Set when scope=location; null when scope=practice. */
  locationSlug: string | null
  licenseType: LicenseTypeKey
  issuingAuthority: string | null
  licenseNumber: string
  issuedDate: string | null
  expirationDate: string | null
  renewalDate: string | null
  status: LicenseStatusKey | null
  contactSlug: string | null
  portalUrl: string | null
  notes: string | null
  /** Practice-scope applies-to locations; empty = all. Always empty when scope=location. */
  appliesToLocationSlugs: string[]
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateOpsLicenseRequest = {
  scope: OpsScopeKey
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
  orgId?: never
}

export type PatchOpsLicenseRequest = {
  scope?: OpsScopeKey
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
  orgId?: never
}
