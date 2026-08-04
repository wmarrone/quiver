import {
  annualizedAmount,
  buildOpsSignals,
  daysUntil,
  formatDueLabel,
  noticeDeadline,
  severityForDays,
} from '@/components/operational/opsSignals'
import type {
  EquipmentResponse,
  LocationResponse,
  OpsLicenseResponse,
  VendorContractResponse,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'

const NOW = new Date('2026-06-15T12:00:00.000Z')

function loc(
  partial: Partial<LocationResponse> & Pick<LocationResponse, 'slug' | 'name'>,
): LocationResponse {
  return {
    id: 1,
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub',
    type: 'physical',
    addressLine1: null,
    addressLine2: null,
    city: 'Austin',
    state: 'TX',
    postalCode: null,
    country: 'US',
    phone: null,
    clinicType: null,
    fax: null,
    website: null,
    taxId: null,
    squareFootage: null,
    treatmentRoomCount: null,
    internalCode: null,
    timeZone: null,
    tenure: null,
    hasMortgage: null,
    occupiedSince: null,
    operatingSchedule: null,
    operationalStatus: null,
    acquiredDate: null,
    hours: [],
    openedOn: null,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...partial,
  }
}

function contract(
  partial: Partial<VendorContractResponse> & Pick<VendorContractResponse, 'slug'>,
): VendorContractResponse {
  return {
    id: 1,
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub',
    scope: 'practice',
    locationSlug: null,
    vendorSlug: 'vendor-a',
    contractType: 'rent',
    insuranceType: null,
    description: null,
    amount: null,
    billingFrequency: null,
    startDate: null,
    endDate: null,
    renewalDate: null,
    autoRenew: false,
    cancellationNoticeDays: null,
    accountNumber: null,
    contactSlug: null,
    portalUrl: null,
    status: 'active',
    notes: null,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...partial,
  }
}

function license(
  partial: Partial<OpsLicenseResponse> & Pick<OpsLicenseResponse, 'slug' | 'licenseNumber'>,
): OpsLicenseResponse {
  return {
    id: 1,
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub',
    scope: 'practice',
    locationSlug: null,
    licenseType: 'business_operating',
    issuingAuthority: null,
    issuedDate: null,
    expirationDate: null,
    renewalDate: null,
    status: 'active',
    contactSlug: null,
    portalUrl: null,
    notes: null,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...partial,
  }
}

function equipment(
  partial: Partial<EquipmentResponse> & Pick<EquipmentResponse, 'slug'>,
): EquipmentResponse {
  return {
    id: 1,
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub',
    category: 'audiology',
    equipmentType: 'audiometer',
    make: 'Interacoustics',
    model: 'AD629',
    serialNumber: null,
    purchaseCost: null,
    currentValue: null,
    purchaseDate: null,
    warrantyExpiration: null,
    condition: null,
    isSpare: false,
    notes: null,
    calibrationDate: null,
    calibrationDueDate: null,
    assignedToUserSlug: null,
    locationSlugs: [],
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...partial,
  }
}

describe('opsSignals helpers', () => {
  it('annualizes by billing frequency', () => {
    expect(annualizedAmount(100, 'monthly')).toBe(1200)
    expect(annualizedAmount(100, 'quarterly')).toBe(400)
    expect(annualizedAmount(100, 'annual')).toBe(100)
    expect(annualizedAmount(100, 'one_time')).toBe(0)
    expect(annualizedAmount(null, 'monthly')).toBe(0)
  })

  it('computes notice deadline as endDate minus cancellationNoticeDays', () => {
    expect(noticeDeadline({ endDate: '2026-12-31', cancellationNoticeDays: 60 })).toBe('2026-11-01')
    expect(noticeDeadline({ endDate: '2026-12-31', cancellationNoticeDays: null })).toBeNull()
    expect(noticeDeadline({ endDate: null, cancellationNoticeDays: 30 })).toBeNull()
  })

  it('buckets severity and formats due labels', () => {
    expect(daysUntil('2026-06-10', NOW)).toBe(-5)
    expect(daysUntil('2026-06-15', NOW)).toBe(0)
    expect(daysUntil('2026-06-25', NOW)).toBe(10)
    expect(severityForDays(-1)).toBe('critical')
    expect(severityForDays(14)).toBe('critical')
    expect(severityForDays(30)).toBe('warning')
    expect(severityForDays(90)).toBe('info')
    expect(severityForDays(91)).toBeNull()
    expect(formatDueLabel(-12)).toBe('Overdue 12d')
    expect(formatDueLabel(9)).toBe('Due in 9d')
    expect(formatDueLabel(0)).toBe('Due today')
  })
})

describe('buildOpsSignals', () => {
  it('sums annual spend and excludes one-time from run-rate', () => {
    const signals = buildOpsSignals(
      {
        locations: [],
        contracts: [
          contract({
            slug: 'c-monthly',
            amount: 1000,
            billingFrequency: 'monthly',
          }),
          contract({
            slug: 'c-once',
            amount: 5000,
            billingFrequency: 'one_time',
            contractType: 'other',
          }),
        ],
        licenses: [],
        equipment: [],
      },
      {},
      NOW,
    )
    expect(signals.annualSpend).toBe(12_000)
    expect(signals.oneTimeSpend).toBe(5000)
  })

  it('flags license and notice-window attention with severity sort', () => {
    const signals = buildOpsSignals(
      {
        locations: [loc({ slug: 'hub-main', name: 'Hub Main', tenure: 'leased' })],
        contracts: [
          contract({
            slug: 'c-lease',
            contractType: 'rent',
            locationSlug: 'hub-main',
            scope: 'location',
            endDate: '2026-12-01',
            cancellationNoticeDays: 90,
            autoRenew: true,
            amount: 2000,
            billingFrequency: 'monthly',
          }),
        ],
        licenses: [
          license({
            slug: 'lic-expired',
            licenseNumber: 'TX-1',
            expirationDate: '2026-05-01',
            status: 'expired',
          }),
          license({
            slug: 'lic-soon',
            licenseNumber: 'TX-2',
            expirationDate: '2026-07-01',
            status: 'active',
          }),
        ],
        equipment: [],
      },
      { practiceSlug: 'hub' },
      NOW,
    )

    expect(signals.worst).toBe('critical')
    expect(signals.attention[0]?.kind).toBe('license')
    expect(signals.attention[0]?.severity).toBe('critical')
    // Notice window: 2026-12-01 - 90d = 2026-09-02 → ~79 days → info
    expect(signals.attention.some((a) => a.kind === 'notice')).toBe(true)
    expect(signals.expiring.licenses90).toBe(2)
  })

  it('detects leased site without rent and site without insurance', () => {
    const signals = buildOpsSignals(
      {
        locations: [loc({ slug: 'hub-main', name: 'Hub Main', tenure: 'leased' })],
        contracts: [],
        licenses: [license({ slug: 'lic-1', licenseNumber: 'X', expirationDate: '2027-01-01' })],
        equipment: [],
      },
      { practiceSlug: 'hub' },
      NOW,
    )

    expect(signals.attention.some((a) => a.id === 'gap:rent:hub-main')).toBe(true)
    expect(signals.attention.some((a) => a.id === 'gap:insurance:hub-main')).toBe(true)
  })

  it('flags calibration overdue and sums asset value', () => {
    const signals = buildOpsSignals(
      {
        locations: [],
        contracts: [],
        licenses: [],
        equipment: [
          equipment({
            slug: 'eq-1',
            currentValue: 12_000,
            calibrationDueDate: '2026-05-01',
            warrantyExpiration: '2026-07-01',
          }),
        ],
      },
      { practiceSlug: 'hub' },
      NOW,
    )
    expect(signals.assetValue).toBe(12_000)
    expect(signals.equipmentReadiness.calibrationOverdue).toBe(1)
    expect(signals.equipmentReadiness.warranty90).toBe(1)
    expect(signals.attention.some((a) => a.kind === 'calibration')).toBe(true)
  })

  it('scopes contracts and equipment by location context', () => {
    const signals = buildOpsSignals(
      {
        locations: [
          loc({ slug: 'hub-main', name: 'Hub Main' }),
          loc({ slug: 'hub-east', name: 'Hub East' }),
        ],
        contracts: [
          contract({
            slug: 'c-main',
            locationSlug: 'hub-main',
            scope: 'location',
            amount: 100,
            billingFrequency: 'annual',
          }),
          contract({
            slug: 'c-east',
            locationSlug: 'hub-east',
            scope: 'location',
            amount: 500,
            billingFrequency: 'annual',
            contractType: 'utilities',
          }),
        ],
        licenses: [],
        equipment: [
          equipment({ slug: 'eq-main', locationSlugs: ['hub-main'], currentValue: 1000 }),
          equipment({ slug: 'eq-east', locationSlugs: ['hub-east'], currentValue: 9000 }),
        ],
      },
      { practiceSlug: 'hub', locationSlug: 'hub-main' },
      NOW,
    )
    expect(signals.counts.contracts).toBe(1)
    expect(signals.annualSpend).toBe(100)
    expect(signals.assetValue).toBe(1000)
    expect(signals.counts.equipment).toBe(1)
  })
})
