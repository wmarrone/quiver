import {
  equipmentAttentionItems,
  EquipmentSummaryCard,
} from '@/components/operational/EquipmentSummaryCard'
import { renderWithProviders } from '@/__tests__/test-utils'
import type { EquipmentResponse } from '@quiver/types'
import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const NOW = new Date('2026-06-15T12:00:00.000Z')

function equipment(partial: Partial<EquipmentResponse> = {}): EquipmentResponse {
  return {
    id: 1,
    slug: 'eq-1',
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub Practice',
    category: 'audiology',
    equipmentType: 'audiometer',
    make: 'Interacoustics',
    model: 'AD629',
    serialNumber: 'SN-100',
    purchaseCostCents: null,
    currentValueCents: '250000',
    purchaseDate: null,
    warrantyExpiration: '2026-07-01',
    condition: 'good',
    isSpare: false,
    notes: null,
    calibrationDate: null,
    calibrationDueDate: '2026-05-01',
    assignedToUserSlug: null,
    locationSlugs: ['hub-main'],
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...partial,
  }
}

describe('equipmentAttentionItems', () => {
  it('flags calibration overdue and warranty within window', () => {
    const items = equipmentAttentionItems(equipment(), NOW)
    expect(items.some((a) => a.id === 'calibration:eq-1')).toBe(true)
    expect(items.some((a) => a.id === 'warranty:eq-1')).toBe(true)
  })

  it('returns empty when dates are far out', () => {
    const items = equipmentAttentionItems(
      equipment({
        calibrationDueDate: '2028-01-01',
        warrantyExpiration: '2028-01-01',
      }),
      NOW,
    )
    expect(items).toHaveLength(0)
  })
})

describe('EquipmentSummaryCard', () => {
  it('renders make/model, serial, location name, and edit action', () => {
    const onEdit = vi.fn()
    const names = new Map([['hub-main', 'Hub Main']])
    renderWithProviders(
      <EquipmentSummaryCard
        equipment={equipment()}
        locationNamesBySlug={names}
        onEdit={onEdit}
      />,
    )

    expect(screen.getByText('Interacoustics AD629')).toBeInTheDocument()
    expect(screen.getByText('SN-100')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Hub Main' })).toHaveAttribute(
      'href',
      '/operational/locations/hub-main',
    )
    expect(screen.getByText('Good')).toBeInTheDocument()
    expect(screen.getByText('Calibration due')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
  })
})
