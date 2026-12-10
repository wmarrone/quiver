import { OpsAttentionPanel } from '@/components/operational/OpsAttentionPanel'
import { buildOpsSignals } from '@/components/operational/opsSignals'
import { makeEquipment, PINNED_NOW } from '@/components/operational/__tests__/equipmentTestFixtures'
import type { OpsLicenseResponse } from '@quiver/types'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

function makeLicense(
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

describe('OpsAttentionPanel after SeverityIcon extraction (QVR-292-AC11)', () => {
  it('renders critical, warning, and info icons with preserved classes, aria-hidden, and 10-day critical calibration severity', () => {
    const signals = buildOpsSignals(
      {
        locations: [],
        contracts: [],
        licenses: [
          makeLicense({
            id: 2,
            slug: 'lic-warn',
            licenseNumber: 'WARN-20',
            expirationDate: '2026-07-05',
          }),
          makeLicense({
            id: 3,
            slug: 'lic-info',
            licenseNumber: 'INFO-60',
            expirationDate: '2026-08-14',
          }),
        ],
        equipment: [
          makeEquipment({
            id: 1,
            slug: 'eq-cal-10',
            make: 'GSI',
            model: 'AudioStar Pro',
            calibrationDueDate: '2026-06-25',
          }),
        ],
      },
      {},
      PINNED_NOW,
    )

    const calItem = signals.attention.find((item) => item.kind === 'calibration')
    expect(calItem?.severity).toBe('critical')

    render(<OpsAttentionPanel items={signals.attention} variant="full" />)

    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(3)

    const criticalRow = rows.find((row) => within(row).queryByText('Calibration due') != null)
    const warningRow = rows.find((row) => within(row).queryByText('WARN-20') != null)
    const infoRow = rows.find((row) => within(row).queryByText('INFO-60') != null)

    expect(criticalRow).toBeDefined()
    expect(warningRow).toBeDefined()
    expect(infoRow).toBeDefined()

    const criticalIcon = criticalRow!.querySelector('svg')
    const warningIcon = warningRow!.querySelector('svg')
    const infoIcon = infoRow!.querySelector('svg')

    expect(criticalIcon).not.toBeNull()
    expect(criticalIcon).toHaveAttribute('aria-hidden', 'true')
    expect(criticalIcon).toHaveClass('text-destructive')
    expect(criticalIcon).toHaveClass('mt-0.5')
    expect(criticalIcon).toHaveClass('size-3.5')
    expect(criticalIcon).toHaveClass('shrink-0')

    expect(warningIcon).not.toBeNull()
    expect(warningIcon).toHaveAttribute('aria-hidden', 'true')
    expect(warningIcon).toHaveClass('text-warning')
    expect(warningIcon).toHaveClass('mt-0.5')
    expect(warningIcon).toHaveClass('size-3.5')
    expect(warningIcon).toHaveClass('shrink-0')

    expect(infoIcon).not.toBeNull()
    expect(infoIcon).toHaveAttribute('aria-hidden', 'true')
    expect(infoIcon).toHaveClass('text-info')
    expect(infoIcon).toHaveClass('mt-0.5')
    expect(infoIcon).toHaveClass('size-3.5')
    expect(infoIcon).toHaveClass('shrink-0')

    expect(criticalIcon!.innerHTML).not.toBe(warningIcon!.innerHTML)
    expect(warningIcon!.innerHTML).not.toBe(infoIcon!.innerHTML)
    expect(criticalIcon!.innerHTML).not.toBe(infoIcon!.innerHTML)
  })
})
