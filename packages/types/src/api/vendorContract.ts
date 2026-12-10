import type { BillingFrequencyKey } from '../billingFrequencies.js'
import type { ContractStatusKey } from '../contractStatuses.js'
import type { ContractTypeKey } from '../contractTypes.js'
import type { InsuranceTypeKey } from '../insuranceTypes.js'
import type { OpsScopeKey } from '../opsScopes.js'
import type { RentStepView } from '../rentSteps.js'

/** One active rent step nested on a vendor contract. No id and no org id. */
export type VendorContractRentStep = RentStepView

/** HTTP API DTOs for `/api/vendor-contracts`. */
export type VendorContractResponse = {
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
  vendorSlug: string
  /**
   * Linked vendor's name, read from the stored link so a rolled-up contract can name a vendor
   * outside the caller's vendor list. Null when it cannot be resolved.
   */
  vendorName: string | null
  /** True when the linked vendor is deactivated. */
  vendorDeactivated: boolean
  /** Null when the stored code is not in the catalog. See `contractTypeUnknown`. */
  contractType: ContractTypeKey | null
  /** `Unknown (code N)` when `contractType` is null. Null when the type is known. */
  contractTypeUnknown: string | null
  insuranceType: InsuranceTypeKey | null
  /** `Unknown (code N)` when a stored insurance code is not in the catalog. Null when absent or known. */
  insuranceTypeUnknown: string | null
  description: string | null
  /** Signed integer USD cents (TypeORM bigint string; matches CDR). */
  amountCents: string | null
  billingFrequency: BillingFrequencyKey | null
  startDate: string | null
  endDate: string | null
  renewalDate: string | null
  autoRenew: boolean
  cancellationNoticeDays: number | null
  accountNumber: string | null
  contactSlug: string | null
  /** Linked contact's display name, read the same way as `vendorName`. Null when no contact or unresolved. */
  contactName: string | null
  contactTitle: string | null
  /** True when the linked contact is deactivated. False when there is no contact. */
  contactDeactivated: boolean
  portalUrl: string | null
  status: ContractStatusKey | null
  notes: string | null
  /** Practice-scope applies-to locations; empty = all. Always empty when scope=location or network. */
  appliesToLocationSlugs: string[]
  /** Network-scope applies-to practices; empty = all portfolio practices. Always empty when scope≠network. */
  appliesToPracticeSlugs: string[]
  /**
   * Stored documents on this contract (status stored, not removed, same org).
   * Pending uploads are not included.
   */
  documentCount: number
  /** True when a pending upload exists. Pending files are not part of `documentCount`. */
  hasPendingDocument: boolean
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
  /** Active rent steps, date then slug. Required. An old API omits the key; only `stepsOf` tolerates that. */
  steps: VendorContractRentStep[]
}

export type CreateVendorContractRequest = {
  scope: OpsScopeKey
  /**
   * Target practice when creating location/practice-scoped rows from a network context.
   * Omit (or null) when the effective org is itself the owner (practice home, or network-wide).
   */
  ownerPracticeSlug?: string | null
  locationSlug?: string | null
  vendorSlug: string
  contractType: ContractTypeKey
  insuranceType?: InsuranceTypeKey | null
  description?: string | null
  amountCents?: string | null
  billingFrequency?: BillingFrequencyKey | null
  startDate?: string | null
  endDate?: string | null
  renewalDate?: string | null
  autoRenew?: boolean
  cancellationNoticeDays?: number | null
  accountNumber?: string | null
  contactSlug?: string | null
  portalUrl?: string | null
  status?: ContractStatusKey | null
  notes?: string | null
  appliesToLocationSlugs?: string[]
  appliesToPracticeSlugs?: string[]
  /** Omitted means no rows. A client slug on a step is refused. */
  steps?: VendorContractRentStepWrite[]
  orgId?: never
}

export type VendorContractRentStepWrite = {
  effectiveDate: string
  amountCents: string
  note?: string | null
  slug?: string
}

export type PatchVendorContractRequest = {
  scope?: OpsScopeKey
  ownerPracticeSlug?: string | null
  locationSlug?: string | null
  vendorSlug?: string
  contractType?: ContractTypeKey
  insuranceType?: InsuranceTypeKey | null
  description?: string | null
  amountCents?: string | null
  billingFrequency?: BillingFrequencyKey | null
  startDate?: string | null
  endDate?: string | null
  renewalDate?: string | null
  autoRenew?: boolean
  cancellationNoticeDays?: number | null
  accountNumber?: string | null
  contactSlug?: string | null
  portalUrl?: string | null
  status?: ContractStatusKey | null
  notes?: string | null
  appliesToLocationSlugs?: string[]
  appliesToPracticeSlugs?: string[]
  /** Omitted means the stored steps stay. Present means the full active set. */
  steps?: VendorContractRentStepWrite[]
  orgId?: never
}
