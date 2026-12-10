import { describe, expect, it } from 'vitest'
import type { VendorContractResponse } from '@quiver/types'
import { credentialTypeName } from '@/components/operational/catalogTypeName'
import {
  HIDDEN_LINKED_CONTRACT_LABEL,
  describeLinkedContract,
  eligibleContractsForCredentialHost,
  formatContractLinkOptionLabel,
} from '@/components/operational/linkedContractOptions'

function makeContract(overrides: Partial<VendorContractResponse> = {}): VendorContractResponse {
  return {
    id: 1,
    slug: 'cslug12345678901234567',
    orgId: 10,
    ownerOrgSlug: 'acmeorg',
    ownerName: 'Acme Hearing',
    scope: 'practice',
    locationSlug: null,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    vendorSlug: 'v1',
    vendorName: 'Power Co',
    vendorDeactivated: false,
    contactSlug: null,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
    portalUrl: null,
    contractType: 'utilities',
    contractTypeUnknown: null,
    insuranceType: null,
    insuranceTypeUnknown: null,
    description: 'Main Electric',
    amountCents: null,
    billingFrequency: null,
    startDate: null,
    endDate: '2027-12-31',
    renewalDate: null,
    autoRenew: false,
    cancellationNoticeDays: null,
    accountNumber: null,
    status: 'active',
    notes: null,
    deactivatedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    documentCount: 0,
    hasPendingDocument: false,
    ...overrides,
  }
}

describe('linkedContractOptions & credentialTypeName (QVR-201)', () => {
  it('filters eligible contracts by same org, active status, and coverage', () => {
    const cPracticeAll = makeContract({ id: 1, slug: 'c1', scope: 'practice' })
    const cPracticeL1 = makeContract({
      id: 2,
      slug: 'c2',
      scope: 'practice',
      appliesToLocationSlugs: ['loc1'],
    })
    const cLocL1 = makeContract({ id: 3, slug: 'c3', scope: 'location', locationSlug: 'loc1' })
    const cLocL2 = makeContract({ id: 4, slug: 'c4', scope: 'location', locationSlug: 'loc2' })
    const cNetwork = makeContract({ id: 5, slug: 'c5', scope: 'network' })
    const cDeactivated = makeContract({
      id: 6,
      slug: 'c6',
      scope: 'practice',
      deactivatedAt: '2026-05-01T00:00:00.000Z',
    })
    const cOtherOrg = makeContract({ id: 7, slug: 'c7', orgId: 20, scope: 'practice' })
    const all = [cPracticeAll, cPracticeL1, cLocL1, cLocL2, cNetwork, cDeactivated, cOtherOrg]

    expect(eligibleContractsForCredentialHost(all, 10, 'org', null).map((c) => c.slug)).toEqual([
      'c1',
      'c2',
    ])
    expect(
      eligibleContractsForCredentialHost(all, 10, 'location', 'loc1').map((c) => c.slug),
    ).toEqual(['c1', 'c2', 'c3'])
    expect(
      eligibleContractsForCredentialHost(all, 10, 'location', 'loc2').map((c) => c.slug),
    ).toEqual(['c1', 'c4'])
  })

  it('formats option labels without raw slugs and describes hidden vs visible links (Mr Wonderful F1)', () => {
    const withDesc = makeContract({ description: 'Electric Service', endDate: '2027-06-30' })
    expect(formatContractLinkOptionLabel(withDesc)).toBe(
      'Electric Service — Power Co (ends 2027-06-30)',
    )
    const noDescNoEnd = makeContract({ description: null, endDate: null })
    expect(formatContractLinkOptionLabel(noDescNoEnd)).toBe('Utilities — Power Co (no end date)')

    const map = new Map([[withDesc.slug, withDesc]])
    expect(describeLinkedContract(null, map)).toBeNull()
    expect(describeLinkedContract({ visible: false }, map)).toEqual({
      visible: false,
      label: HIDDEN_LINKED_CONTRACT_LABEL,
      active: null,
      needsRelink: false,
    })
    expect(
      describeLinkedContract(
        { visible: true, slug: withDesc.slug, active: false, needsRelink: true },
        map,
      ),
    ).toEqual({
      visible: true,
      label: 'Electric Service — Power Co (ends 2027-06-30)',
      active: false,
      needsRelink: true,
    })
    // When contract list is not loaded, never leaks raw slug
    expect(
      describeLinkedContract(
        { visible: true, slug: 'secretrawslug123456789', active: true, needsRelink: false },
        new Map(),
      )?.label,
    ).toBe('Linked contract')
  })

  it('maps credentialTypeName with blank for null and unknown label fallback', () => {
    expect(credentialTypeName('vendor_portal', null)).toBe('Vendor portal')
    expect(credentialTypeName('other', null)).toBe('Other')
    expect(credentialTypeName(null, 'Unknown (code 99)')).toBe('Unknown (code 99)')
    expect(credentialTypeName(null, null)).toBe('')
    expect(credentialTypeName(undefined, undefined)).toBe('')
  })
})
