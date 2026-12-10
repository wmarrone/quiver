import { contractTypeName } from '@/components/operational/catalogTypeName'
import { vendorLabel } from '@/components/operational/masterDataLabels'
import {
  contractCoversCredentialHost,
  type ExternalCredentialLinkedContract,
  type VendorContractResponse,
} from '@quiver/types'

export const HIDDEN_LINKED_CONTRACT_LABEL = 'Linked contract (not visible to you)'

/**
 * Filters a caller's visible contracts to those eligible as a link target for a
 * practice (`org`) or `location` credential host (QVR-201 R3 / R7a / AC10).
 */
export function eligibleContractsForCredentialHost(
  contracts: readonly VendorContractResponse[],
  targetOrgId: number | null,
  hostType: 'org' | 'location',
  hostLocationSlug: string | null,
): VendorContractResponse[] {
  return contracts.filter((c) => {
    if (c.deactivatedAt != null) return false
    if (targetOrgId != null && c.orgId !== targetOrgId) return false
    return contractCoversCredentialHost({
      contractScope: c.scope,
      contractLocationKey: c.locationSlug,
      appliesToLocationKeys: c.appliesToLocationSlugs,
      hostType,
      hostLocationKey: hostLocationSlug,
    })
  })
}

/**
 * Human-readable contract option label (description or contract type, vendor, end date).
 * Never surfaces a raw contract slug.
 */
export function formatContractLinkOptionLabel(contract: VendorContractResponse): string {
  const title =
    contract.description != null && contract.description.trim().length > 0
      ? contract.description.trim()
      : contractTypeName(contract.contractType, contract.contractTypeUnknown)
  const vendor = vendorLabel(contract.vendorName, contract.vendorDeactivated)
  const endPart = contract.endDate != null ? `ends ${contract.endDate}` : 'no end date'
  return `${title} — ${vendor} (${endPart})`
}

export type LinkedContractDisplay = {
  visible: boolean
  label: string
  active: boolean | null
  needsRelink: boolean
}

/**
 * Formats an `ExternalCredentialLinkedContract` for read-only display without ever showing
 * a raw contract slug (QVR-201 BH201P-4 / Mr Wonderful F1).
 */
export function describeLinkedContract(
  linked: ExternalCredentialLinkedContract | null | undefined,
  contractsBySlug: ReadonlyMap<string, VendorContractResponse>,
): LinkedContractDisplay | null {
  if (linked == null) return null
  if (!linked.visible) {
    return {
      visible: false,
      label: HIDDEN_LINKED_CONTRACT_LABEL,
      active: null,
      needsRelink: false,
    }
  }
  const match = contractsBySlug.get(linked.slug)
  return {
    visible: true,
    label: match != null ? formatContractLinkOptionLabel(match) : 'Linked contract',
    active: linked.active,
    needsRelink: linked.needsRelink,
  }
}
