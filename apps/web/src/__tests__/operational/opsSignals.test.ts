import { classifyCalibrationStatus } from '@/components/operational/calibrationStatus'
import {
  annualizedAmountCents,
  buildOpsSignals,
  daysUntil,
  formatDueLabel,
  formatGroupedDetail,
  groupAttentionItems,
  noticeDeadline,
  severityForDays,
  type AttentionItem,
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
    ownerEhrSystem: null,
    ownerEhrPracticeId: null,
    type: 'physical',
    addressLine1: null,
    addressLine2: null,
    city: 'Austin',
    state: 'TX',
    postalCode: null,
    country: 'US',
    phone: null,
    phoneExt: null,
    phoneType: null,
    email: null,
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
    operatingUnitSlug: null,
    tagSlugs: [],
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
    vendorName: 'Vendor A',
    vendorDeactivated: false,
    contractType: 'rent',
    contractTypeUnknown: null,
    insuranceType: null,
    insuranceTypeUnknown: null,
    description: null,
    amountCents: null,
    billingFrequency: null,
    startDate: null,
    endDate: null,
    renewalDate: null,
    autoRenew: false,
    cancellationNoticeDays: null,
    accountNumber: null,
    contactSlug: null,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
    portalUrl: null,
    status: 'active',
    notes: null,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    documentCount: 0,
    hasPendingDocument: false,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    steps: [],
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
    licenseTypeUnknown: null,
    issuingAuthority: null,
    issuedDate: null,
    expirationDate: null,
    renewalDate: null,
    status: 'active',
    contactSlug: null,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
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
    purchaseCostCents: null,
    currentValueCents: null,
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
  it('annualizes by billing frequency (integer cents)', () => {
    expect(annualizedAmountCents(100_00, 'monthly')).toBe(1_200_00)
    expect(annualizedAmountCents(100_00, 'quarterly')).toBe(400_00)
    expect(annualizedAmountCents(100_00, 'annual')).toBe(100_00)
    expect(annualizedAmountCents(100_00, 'one_time')).toBe(0)
    expect(annualizedAmountCents(null, 'monthly')).toBe(0)
    expect(annualizedAmountCents('2500', 'monthly')).toBe(30_000)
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
  it('QVR-200-AC12 does not add a rent-step attention item', () => {
    const plain = contract({
      slug: 'plain-rent',
      contractType: 'rent',
      amountCents: '100000',
      billingFrequency: 'monthly',
      endDate: '2026-07-01',
    })
    const stepped = contract({
      ...plain,
      steps: [{ slug: 'step-1', effectiveDate: '2026-12-15', amountCents: '120000', note: null }],
    })
    const without = buildOpsSignals(
      { locations: [], contracts: [plain], licenses: [], equipment: [] },
      {},
      NOW,
    )
    const withSteps = buildOpsSignals(
      { locations: [], contracts: [stepped], licenses: [], equipment: [] },
      {},
      NOW,
    )
    expect(withSteps.attention).toEqual(without.attention)
    expect(JSON.stringify(withSteps.attention)).not.toContain('rent step')
    expect(JSON.stringify(withSteps.attention)).not.toContain('increase')
    expect(withSteps.annualSpendCents).toBe(1319671)
    expect(without.annualSpendCents).toBe(1_200_000)
  })

  it('sums annual spend and excludes one-time from run-rate', () => {
    const signals = buildOpsSignals(
      {
        locations: [],
        contracts: [
          contract({
            slug: 'c-monthly',
            amountCents: '100000',
            billingFrequency: 'monthly',
          }),
          contract({
            slug: 'c-once',
            amountCents: '500000',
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
    expect(signals.annualSpendCents).toBe(1_200_000)
    expect(signals.oneTimeSpendCents).toBe(500_000)
  })

  it('reduces annual spend for monthly credit (negative amountCents)', () => {
    const signals = buildOpsSignals(
      {
        locations: [],
        contracts: [
          contract({
            slug: 'c-spend',
            amountCents: '100000',
            billingFrequency: 'monthly',
          }),
          contract({
            slug: 'c-credit',
            amountCents: '-10000',
            billingFrequency: 'monthly',
            contractType: 'other',
          }),
        ],
        licenses: [],
        equipment: [],
      },
      {},
      NOW,
    )
    expect(signals.annualSpendCents).toBe(1_200_000 - 120_000)
  })

  it('reduces asset value for negative currentValueCents', () => {
    const signals = buildOpsSignals(
      {
        locations: [],
        contracts: [],
        licenses: [],
        equipment: [
          equipment({ slug: 'eq-a', currentValueCents: '100000' }),
          equipment({ slug: 'eq-b', currentValueCents: '-25000' }),
        ],
      },
      {},
      NOW,
    )
    expect(signals.assetValueCents).toBe(75_000)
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
            amountCents: '200000',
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
    expect(signals.attention.find((a) => a.kind === 'notice')?.detail).toBe(
      'Auto-renew — cancel before notice deadline',
    )
    expect(signals.expiring.licenses90).toBe(2)
  })

  it('names a notice that is not auto-renew, and skips a notice when no deadline exists', () => {
    const withNotice = buildOpsSignals(
      {
        locations: [],
        contracts: [
          contract({
            slug: 'c-notice',
            endDate: '2026-12-01',
            cancellationNoticeDays: 90,
            autoRenew: false,
          }),
        ],
        licenses: [],
        equipment: [],
      },
      {},
      NOW,
    )
    expect(withNotice.attention.find((a) => a.kind === 'notice')?.detail).toBe(
      'Cancellation notice deadline',
    )

    const noDeadline = buildOpsSignals(
      {
        locations: [],
        contracts: [
          contract({
            slug: 'c-open',
            endDate: '2026-12-01',
            cancellationNoticeDays: null,
            autoRenew: true,
          }),
        ],
        licenses: [],
        equipment: [],
      },
      {},
      NOW,
    )
    expect(noDeadline.attention.some((a) => a.kind === 'notice')).toBe(false)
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
            currentValueCents: '1200000',
            calibrationDueDate: '2026-05-01',
            warrantyExpiration: '2026-07-01',
          }),
        ],
      },
      { practiceSlug: 'hub' },
      NOW,
    )
    expect(signals.assetValueCents).toBe(1_200_000)
    expect(signals.equipmentReadiness.calibrationOverdue).toBe(1)
    expect(signals.equipmentReadiness.warranty90).toBe(1)
    expect(signals.attention.some((a) => a.kind === 'calibration')).toBe(true)
  })

  it('uses classifyCalibrationStatus boundaries (-1, 0, 1, 30, 31, null, deactivated) for KPI counts while keeping attention severityForDays', () => {
    const items = [
      equipment({ id: 1, slug: 'cal-m1', calibrationDueDate: '2026-06-14' }),
      equipment({ id: 2, slug: 'cal-0', calibrationDueDate: '2026-06-15' }),
      equipment({ id: 3, slug: 'cal-1', calibrationDueDate: '2026-06-16' }),
      equipment({ id: 4, slug: 'cal-30', calibrationDueDate: '2026-07-15' }),
      equipment({ id: 5, slug: 'cal-31', calibrationDueDate: '2026-07-16' }),
      equipment({ id: 6, slug: 'cal-null', calibrationDueDate: null }),
      equipment({
        id: 7,
        slug: 'cal-deact',
        calibrationDueDate: '2026-06-14',
        deactivatedAt: '2026-06-01T00:00:00.000Z',
      }),
    ]
    const signals = buildOpsSignals(
      { locations: [], contracts: [], licenses: [], equipment: items },
      {},
      NOW,
    )

    const statuses = items.map((row) => classifyCalibrationStatus(row, NOW))
    expect(signals.equipmentReadiness.calibrationOverdue).toBe(1)
    expect(signals.equipmentReadiness.calibrationDue30).toBe(3)
    expect(signals.equipmentReadiness.calibrationOverdue).toBe(
      statuses.filter((s) => s.kind === 'overdue').length,
    )
    expect(signals.equipmentReadiness.calibrationDue30).toBe(
      statuses.filter((s) => s.kind === 'due_soon').length,
    )
    expect(signals.attention.find((a) => a.id === 'calibration:cal-1')?.severity).toBe('critical')
    expect(signals.attention.find((a) => a.id === 'calibration:cal-30')?.severity).toBe('warning')
    expect(signals.attention.find((a) => a.id === 'calibration:cal-31')?.severity).toBe('info')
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
            amountCents: '10000',
            billingFrequency: 'annual',
          }),
          contract({
            slug: 'c-east',
            locationSlug: 'hub-east',
            scope: 'location',
            amountCents: '50000',
            billingFrequency: 'annual',
            contractType: 'utilities',
          }),
        ],
        licenses: [],
        equipment: [
          equipment({ slug: 'eq-main', locationSlugs: ['hub-main'], currentValueCents: '100000' }),
          equipment({ slug: 'eq-east', locationSlugs: ['hub-east'], currentValueCents: '900000' }),
        ],
      },
      { practiceSlug: 'hub', locationSlug: 'hub-main' },
      NOW,
    )
    expect(signals.counts.contracts).toBe(1)
    expect(signals.annualSpendCents).toBe(10_000)
    expect(signals.assetValueCents).toBe(100_000)
    expect(signals.counts.equipment).toBe(1)
  })

  it('scopes coverage gaps to the location context (not every practice site)', () => {
    const signals = buildOpsSignals(
      {
        locations: [
          loc({ slug: 'hub-main', name: 'Hub Main', tenure: 'leased' }),
          loc({ slug: 'hub-east', name: 'Hub East', tenure: 'leased' }),
        ],
        contracts: [],
        licenses: [license({ slug: 'lic-1', licenseNumber: 'X', expirationDate: '2027-01-01' })],
        equipment: [],
      },
      { practiceSlug: 'hub', locationSlug: 'hub-main' },
      NOW,
    )
    expect(signals.attention.some((a) => a.id === 'gap:rent:hub-main')).toBe(true)
    expect(signals.attention.some((a) => a.id === 'gap:rent:hub-east')).toBe(false)
    expect(signals.attention.some((a) => a.id === 'gap:insurance:hub-main')).toBe(true)
    expect(signals.attention.some((a) => a.id === 'gap:insurance:hub-east')).toBe(false)
  })

  it('does not flag active locations with no operating unit (QVR-113-AC1a)', () => {
    const signals = buildOpsSignals(
      {
        locations: [
          loc({ slug: 'hub-main', name: 'Hub Main', operatingUnitSlug: null }),
          loc({
            slug: 'hub-east',
            name: 'Hub East',
            operatingUnitSlug: 'midwest',
          }),
          loc({
            slug: 'hub-old',
            name: 'Hub Old',
            operatingUnitSlug: null,
            deactivatedAt: '2026-01-01T00:00:00.000Z',
          }),
        ],
        contracts: [],
        licenses: [],
        equipment: [],
      },
      {},
      NOW,
    )
    expect(signals.attention.some((a) => a.id.startsWith('gap:operating-unit:'))).toBe(false)

    const onlyUnassigned = buildOpsSignals(
      {
        locations: [loc({ slug: 'solo', name: 'Solo', operatingUnitSlug: null })],
        contracts: [],
        licenses: [],
        equipment: [],
      },
      {},
      NOW,
    )
    expect(onlyUnassigned.attention).toHaveLength(0)
    expect(onlyUnassigned.worst).toBeNull()
  })

  it('scopes contracts and equipment by operating unit via associated locations', () => {
    const signals = buildOpsSignals(
      {
        locations: [
          loc({ slug: 'hub-main', name: 'Hub Main', operatingUnitSlug: 'midwest' }),
          loc({ slug: 'hub-east', name: 'Hub East', operatingUnitSlug: 'ent-clinics' }),
        ],
        contracts: [
          contract({
            slug: 'c-main',
            locationSlug: 'hub-main',
            scope: 'location',
            amountCents: '10000',
            billingFrequency: 'annual',
          }),
          contract({
            slug: 'c-east',
            locationSlug: 'hub-east',
            scope: 'location',
            amountCents: '50000',
            billingFrequency: 'annual',
            contractType: 'utilities',
          }),
        ],
        licenses: [],
        equipment: [
          equipment({ slug: 'eq-main', locationSlugs: ['hub-main'], currentValueCents: '100000' }),
          equipment({ slug: 'eq-east', locationSlugs: ['hub-east'], currentValueCents: '900000' }),
        ],
      },
      { operatingUnitSlug: 'midwest' },
      NOW,
    )
    expect(signals.counts.locations).toBe(1)
    expect(signals.counts.contracts).toBe(1)
    expect(signals.annualSpendCents).toBe(10_000)
    expect(signals.counts.equipment).toBe(1)
    expect(signals.assetValueCents).toBe(100_000)
  })

  it('scopes locations by tag slug', () => {
    const signals = buildOpsSignals(
      {
        locations: [
          loc({
            slug: 'hub-main',
            name: 'Hub Main',
            tagSlugs: ['ohio'],
            operatingUnitSlug: 'midwest',
          }),
          loc({
            slug: 'hub-east',
            name: 'Hub East',
            tagSlugs: ['tpa'],
            operatingUnitSlug: 'ent-clinics',
          }),
        ],
        contracts: [],
        licenses: [],
        equipment: [],
      },
      { tagSlug: 'ohio' },
      NOW,
    )
    expect(signals.counts.locations).toBe(1)
  })
})

describe('groupAttentionItems', () => {
  function gap(
    title: string,
    detail: string,
    severity: AttentionItem['severity'] = 'info',
  ): AttentionItem {
    return {
      id: `gap:${title}:${detail}`,
      kind: 'gap',
      severity,
      title,
      detail,
      dueDate: null,
      daysUntil: null,
      section: 'contracts',
    }
  }

  it('collapses same-type coverage gaps into one counted row', () => {
    const groups = groupAttentionItems([
      gap('No insurance contract', 'Site A'),
      gap('No insurance contract', 'Site B'),
      gap('No insurance contract', 'Site C'),
      gap('Missing lease contract', 'Site A', 'warning'),
      gap('Missing lease contract', 'Site B', 'warning'),
    ])

    expect(groups).toHaveLength(2)
    const insurance = groups.find((g) => g.title.includes('insurance'))
    const lease = groups.find((g) => g.title.includes('lease'))
    expect(insurance).toMatchObject({
      count: 3,
      title: '3 locations need an insurance contract',
      detail: 'Site A, Site B, Site C',
      severity: 'info',
    })
    expect(lease).toMatchObject({
      count: 2,
      title: '2 locations need a lease contract',
      detail: 'Site A, Site B',
      severity: 'warning',
    })
  })

  it('keeps a single item title unchanged', () => {
    const groups = groupAttentionItems([gap('No insurance contract', 'Only Site')])
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({
      count: 1,
      title: 'No insurance contract',
      detail: 'Only Site',
    })
  })
})

describe('formatGroupedDetail', () => {
  it('truncates with an ellipsis when over the character budget', () => {
    const detail = formatGroupedDetail(
      ['Alpha Clinic', 'Beta Hearing', 'Gamma Audiology', 'Delta Care'],
      40,
    )
    expect(detail.endsWith('…')).toBe(true)
    expect(detail.length).toBeLessThanOrEqual(41)
    expect(detail).toContain('Alpha Clinic')
  })
})
