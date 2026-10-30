import { LocationSummaryCard } from '@/components/operational/LocationSummaryCard'
import { OperatingUnitSummaryCard } from '@/components/operational/OperatingUnitSummaryCard'
import { OpsAttentionPanel } from '@/components/operational/OpsAttentionPanel'
import { OpsMetricStrip } from '@/components/operational/OpsMetricStrip'
import { PracticeSummaryCard } from '@/components/operational/PracticeSummaryCard'
import { buildOpsSignals } from '@/components/operational/opsSignals'
import type { LocationResponse } from '@quiver/types'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

function unassignedLocation(): LocationResponse {
  return {
    id: 1,
    slug: 'solo',
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub',
    ownerEhrSystem: null,
    ownerEhrPracticeId: null,
    name: 'Solo',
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
  }
}

describe('unassigned locations are not an attention warning', () => {
  it('shows All clear on the summary cards, strip, and panel (QVR-113-AC1c)', () => {
    const location = unassignedLocation()
    const signals = buildOpsSignals(
      {
        locations: [location],
        contracts: [],
        licenses: [],
        equipment: [],
      },
      {},
    )

    render(
      <MemoryRouter>
        <PracticeSummaryCard name="Hub" orgSlug="hub" signals={signals} states={['TX']} />
        <LocationSummaryCard location={location} signals={signals} />
        <OperatingUnitSummaryCard
          name="North"
          slug="north"
          ownerName="Hub"
          ownerOrgSlug="hub"
          code={null}
          signals={signals}
        />
        <OpsMetricStrip signals={signals} />
        <OpsAttentionPanel items={signals.attention} />
      </MemoryRouter>,
    )

    expect(screen.getAllByText('All clear').length).toBeGreaterThanOrEqual(3)
    expect(
      screen.getAllByText('All clear — nothing needs attention').length,
    ).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText(/Needs operating unit/i)).toBeNull()
    const needsAttention = screen
      .getByText('Needs attention')
      .closest('[data-slot="signature-card"]')
    expect(needsAttention).toHaveAttribute('data-variant', 'forest')
    expect(needsAttention).toHaveTextContent('0')
  })
})
