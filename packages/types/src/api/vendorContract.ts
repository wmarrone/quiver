import type { BillingFrequencyKey } from '../billingFrequencies.js'
import type { ContractStatusKey } from '../contractStatuses.js'
import type { ContractTypeKey } from '../contractTypes.js'
import type { InsuranceTypeKey } from '../insuranceTypes.js'
import type { OpsScopeKey } from '../opsScopes.js'

/** HTTP API DTOs for `/api/vendor-contracts`. */
export type VendorContractResponse = {
  id: number
  slug: string
  orgId: number
  scope: OpsScopeKey
  /** Set when scope=location; null when scope=practice. */
  locationSlug: string | null
  vendorSlug: string
  contractType: ContractTypeKey
  insuranceType: InsuranceTypeKey | null
  description: string | null
  amount: number | null
  billingFrequency: BillingFrequencyKey | null
  startDate: string | null
  endDate: string | null
  renewalDate: string | null
  autoRenew: boolean
  cancellationNoticeDays: number | null
  accountNumber: string | null
  contactSlug: string | null
  portalUrl: string | null
  status: ContractStatusKey | null
  notes: string | null
  /** Practice-scope applies-to locations; empty = all. Always empty when scope=location. */
  appliesToLocationSlugs: string[]
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateVendorContractRequest = {
  scope: OpsScopeKey
  locationSlug?: string | null
  vendorSlug: string
  contractType: ContractTypeKey
  insuranceType?: InsuranceTypeKey | null
  description?: string | null
  amount?: number | null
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
  orgId?: never
}

export type PatchVendorContractRequest = {
  scope?: OpsScopeKey
  locationSlug?: string | null
  vendorSlug?: string
  contractType?: ContractTypeKey
  insuranceType?: InsuranceTypeKey | null
  description?: string | null
  amount?: number | null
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
  orgId?: never
}
