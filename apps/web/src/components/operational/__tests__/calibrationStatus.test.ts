import {
  calibrationStatusText,
  classifyCalibrationStatus,
} from '@/components/operational/calibrationStatus'
import { buildOpsSignals } from '@/components/operational/opsSignals'
import { makeEquipment, PINNED_NOW } from '@/components/operational/__tests__/equipmentTestFixtures'
import type { EquipmentResponse } from '@quiver/types'
import { afterEach, describe, expect, it, vi } from 'vitest'

describe('classifyCalibrationStatus', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('classifies overdue, due-soon, beyond-30, null, invalid, and deactivated rows (QVR-292-AC4, AC5, AC7, AC8, AC9)', () => {
    expect(classifyCalibrationStatus({ calibrationDueDate: '2026-06-10' }, PINNED_NOW)).toEqual({
      kind: 'overdue',
      daysUntil: -5,
      daysOverdue: 5,
    })
    expect(classifyCalibrationStatus({ calibrationDueDate: '2026-06-14' }, PINNED_NOW)).toEqual({
      kind: 'overdue',
      daysUntil: -1,
      daysOverdue: 1,
    })
    expect(classifyCalibrationStatus({ calibrationDueDate: '2026-06-15' }, PINNED_NOW)).toEqual({
      kind: 'due_soon',
      daysUntil: 0,
    })
    expect(classifyCalibrationStatus({ calibrationDueDate: '2026-06-16' }, PINNED_NOW)).toEqual({
      kind: 'due_soon',
      daysUntil: 1,
    })
    expect(classifyCalibrationStatus({ calibrationDueDate: '2026-07-15' }, PINNED_NOW)).toEqual({
      kind: 'due_soon',
      daysUntil: 30,
    })
    expect(classifyCalibrationStatus({ calibrationDueDate: '2026-07-16' }, PINNED_NOW)).toEqual({
      kind: 'none',
      daysUntil: 31,
    })
    expect(classifyCalibrationStatus({ calibrationDueDate: null }, PINNED_NOW)).toEqual({
      kind: 'none',
      daysUntil: null,
    })
    expect(classifyCalibrationStatus({ calibrationDueDate: undefined }, PINNED_NOW)).toEqual({
      kind: 'none',
      daysUntil: null,
    })
    expect(classifyCalibrationStatus({ calibrationDueDate: '' }, PINNED_NOW)).toEqual({
      kind: 'none',
      daysUntil: null,
    })
    expect(classifyCalibrationStatus({ calibrationDueDate: 'not-a-date' }, PINNED_NOW)).toEqual({
      kind: 'none',
      daysUntil: null,
    })
    expect(
      classifyCalibrationStatus(
        { calibrationDueDate: '2026-06-10', deactivatedAt: '2026-06-01T00:00:00.000Z' },
        PINNED_NOW,
      ),
    ).toEqual({ kind: 'none', daysUntil: null })
    expect(
      classifyCalibrationStatus(
        { calibrationDueDate: '2026-06-20', deactivatedAt: '2026-06-01T00:00:00.000Z' },
        PINNED_NOW,
      ),
    ).toEqual({ kind: 'none', daysUntil: null })
  })

  it('flips from due_soon (day 0) to overdue (-1) across UTC midnight (BH292P-1)', () => {
    const beforeUtcMidnight = new Date('2026-06-15T23:59:59.999Z')
    const atUtcMidnight = new Date('2026-06-16T00:00:00.000Z')

    expect(
      classifyCalibrationStatus({ calibrationDueDate: '2026-06-15' }, beforeUtcMidnight),
    ).toEqual({ kind: 'due_soon', daysUntil: 0 })
    expect(classifyCalibrationStatus({ calibrationDueDate: '2026-06-15' }, atUtcMidnight)).toEqual({
      kind: 'overdue',
      daysUntil: -1,
      daysOverdue: 1,
    })
  })

  it('defaults now to the current Date when omitted', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(PINNED_NOW)

    expect(classifyCalibrationStatus({ calibrationDueDate: '2026-06-15' })).toEqual({
      kind: 'due_soon',
      daysUntil: 0,
    })
  })
})

describe('calibrationStatusText', () => {
  it('formats singular, plural, due-today, and none copy per spec (QVR-292-AC6)', () => {
    expect(calibrationStatusText({ kind: 'overdue', daysUntil: -5, daysOverdue: 5 })).toBe(
      'Calibration overdue by 5 days',
    )
    expect(calibrationStatusText({ kind: 'overdue', daysUntil: -1, daysOverdue: 1 })).toBe(
      'Calibration overdue by 1 day',
    )
    expect(calibrationStatusText({ kind: 'due_soon', daysUntil: 0 })).toBe('Calibration due today')
    expect(calibrationStatusText({ kind: 'due_soon', daysUntil: 1 })).toBe(
      'Calibration due in 1 day',
    )
    expect(calibrationStatusText({ kind: 'due_soon', daysUntil: 10 })).toBe(
      'Calibration due in 10 days',
    )
    expect(calibrationStatusText({ kind: 'due_soon', daysUntil: 30 })).toBe(
      'Calibration due in 30 days',
    )
    expect(calibrationStatusText({ kind: 'none', daysUntil: 31 })).toBeNull()
    expect(calibrationStatusText({ kind: 'none', daysUntil: null })).toBeNull()
  })
})

describe('calibration status parity with buildOpsSignals (QVR-292-AC10)', () => {
  it('produces identical overdue and due-within-30 counts over one shared fixture', () => {
    const equipment: EquipmentResponse[] = [
      makeEquipment({ id: 1, slug: 'eq-m5', calibrationDueDate: '2026-06-10' }),
      makeEquipment({ id: 2, slug: 'eq-m1', calibrationDueDate: '2026-06-14' }),
      makeEquipment({ id: 3, slug: 'eq-0', calibrationDueDate: '2026-06-15' }),
      makeEquipment({ id: 4, slug: 'eq-1', calibrationDueDate: '2026-06-16' }),
      makeEquipment({ id: 5, slug: 'eq-30', calibrationDueDate: '2026-07-15' }),
      makeEquipment({ id: 6, slug: 'eq-31', calibrationDueDate: '2026-07-16' }),
      makeEquipment({ id: 7, slug: 'eq-null', calibrationDueDate: null }),
      makeEquipment({
        id: 8,
        slug: 'eq-deact-over',
        calibrationDueDate: '2026-06-12',
        deactivatedAt: '2026-06-01T00:00:00.000Z',
      }),
      makeEquipment({
        id: 9,
        slug: 'eq-deact-soon',
        calibrationDueDate: '2026-06-20',
        deactivatedAt: '2026-06-01T00:00:00.000Z',
      }),
      makeEquipment({
        id: 10,
        slug: 'eq-biz',
        category: 'business',
        equipmentType: 'copier',
        calibrationDueDate: null,
      }),
    ]

    const signals = buildOpsSignals(
      { locations: [], contracts: [], licenses: [], equipment },
      {},
      PINNED_NOW,
    )

    const statuses = equipment.map((row) => classifyCalibrationStatus(row, PINNED_NOW))
    const overdueCount = statuses.filter((s) => s.kind === 'overdue').length
    const dueSoonCount = statuses.filter((s) => s.kind === 'due_soon').length

    expect(overdueCount).toBe(2)
    expect(dueSoonCount).toBe(3)
    expect(signals.equipmentReadiness.calibrationOverdue).toBe(2)
    expect(signals.equipmentReadiness.calibrationDue30).toBe(3)
  })
})
