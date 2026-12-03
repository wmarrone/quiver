import type { LicenseStatusKey } from '../licenseStatuses.js'
import type { LicenseSignalSeverity } from '../licensureSignals.js'
import type { StaffLicenseTypeKey } from '../staffLicenseTypes.js'
import type { UsStateCode } from '../usStates.js'
import type { StaffLicenseRenewalsWindowKey } from '../schemas/staffLicense.js'

export interface StaffOrgRef {
  readonly slug: string
  readonly name: string
}

export interface StaffLocationRef {
  readonly slug: string
  readonly name: string
  readonly ownerOrgSlug: string
}

export interface StaffFilterOptions {
  readonly practices: readonly StaffOrgRef[]
  readonly locations: readonly StaffLocationRef[]
}

export interface StaffRenewalsFilterOptions extends StaffFilterOptions {
  readonly states: readonly string[]
}

/**
 * Provider summary row for `GET /api/staff`.
 * Intentionally omits `npiNumber` (detail-only) and `email` (data minimization).
 */
export interface StaffProviderSummary {
  readonly userSlug: string
  readonly firstName: string | null
  readonly lastName: string | null
  readonly practices: readonly StaffOrgRef[]
  readonly locations: readonly StaffLocationRef[]
  readonly activeLicenseCount: number
  readonly earliestDueDate: string | null
  readonly worstSeverity: LicenseSignalSeverity | null
}

export interface StaffLicenseResponse {
  readonly slug: string
  readonly userSlug: string
  readonly state: string
  readonly licenseType: StaffLicenseTypeKey | null
  readonly licenseTypeUnknown: string | null
  readonly licenseNumber: string
  readonly issuingAuthority: string | null
  readonly issuedOn: string | null
  readonly expiresOn: string | null
  readonly renewsOn: string | null
  readonly status: LicenseStatusKey
  readonly notes: string | null
  readonly dueDate: string | null
  readonly daysUntil: number | null
  readonly severity: LicenseSignalSeverity | null
  readonly deactivatedAt: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

/**
 * Renewal dashboard row for `GET /api/staff/licenses`.
 * Intentionally omits `npiNumber` and `email`.
 */
export interface StaffLicenseRenewalItem extends StaffLicenseResponse {
  readonly providerFirstName: string | null
  readonly providerLastName: string | null
  readonly practices: readonly StaffOrgRef[]
  readonly locations: readonly StaffLocationRef[]
}

/**
 * Mutually exclusive active-license KPI counts computed across all visible providers
 * matching structural filters (`practiceSlug`, `locationSlug`, `state`, `q`),
 * independent of `windowDays`.
 */
export interface StaffLicenseRenewalsSummary {
  readonly expiredOrOverdue: number
  readonly dueWithin14Days: number
  readonly dueWithin30Days: number
  readonly dueWithin90Days: number
}

/**
 * Provider detail payload for `GET /api/staff/:userSlug`.
 * Explicit projection carrying `npiNumber`; omits `email`.
 */
export interface StaffProviderDetailResponse {
  readonly userSlug: string
  readonly firstName: string | null
  readonly lastName: string | null
  readonly npiNumber: string | null
  readonly practices: readonly StaffOrgRef[]
  readonly locations: readonly StaffLocationRef[]
  readonly licenses: readonly StaffLicenseResponse[]
}

export interface StaffProfilePatchResponse {
  readonly userSlug: string
  readonly npiNumber: string | null
  readonly duplicateNpiWarning: boolean
  readonly updatedAt: string
}

export interface StaffListResponse {
  readonly items: readonly StaffProviderSummary[]
  readonly filterOptions: StaffFilterOptions
}

export interface StaffLicenseRenewalsResponse {
  readonly items: readonly StaffLicenseRenewalItem[]
  readonly summary: StaffLicenseRenewalsSummary
  readonly filterOptions: StaffRenewalsFilterOptions
}

export interface StaffListQuery {
  readonly practiceSlug?: string
  readonly locationSlug?: string
  readonly q?: string
}

export interface StaffLicenseRenewalsQuery {
  readonly practiceSlug?: string
  readonly locationSlug?: string
  readonly state?: UsStateCode
  readonly windowDays?: StaffLicenseRenewalsWindowKey
  readonly q?: string
}

export interface CreateStaffLicenseRequest {
  readonly state: UsStateCode
  readonly licenseType: StaffLicenseTypeKey
  readonly licenseNumber: string
  readonly issuingAuthority?: string | null
  readonly issuedOn?: string | null
  readonly expiresOn?: string | null
  readonly renewsOn?: string | null
  readonly status?: LicenseStatusKey
  readonly notes?: string | null
}

export interface PatchStaffLicenseRequest {
  readonly state?: UsStateCode
  readonly licenseType?: StaffLicenseTypeKey
  readonly licenseNumber?: string
  readonly issuingAuthority?: string | null
  readonly issuedOn?: string | null
  readonly expiresOn?: string | null
  readonly renewsOn?: string | null
  readonly status?: LicenseStatusKey
  readonly notes?: string | null
}

export interface PatchStaffProfileRequest {
  readonly npiNumber?: string | null
}
