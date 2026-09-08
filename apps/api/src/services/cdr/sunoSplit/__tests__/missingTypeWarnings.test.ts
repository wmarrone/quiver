import { describe, expect, it } from 'vitest'
import { computeMissingTypeWarnings } from '../missingTypeWarnings'

describe('computeMissingTypeWarnings', () => {
  it('does not warn before grace elapses', () => {
    const warnings = computeMissingTypeWarnings({
      drops: [
        {
          deliveryId: '09_02_2026_02_00_00',
          receivedAt: new Date('2026-09-02T02:05:00Z'),
          kind: 'patient',
        },
      ],
      now: new Date('2026-09-02T06:00:00Z'),
      graceHours: 6,
    })
    expect(warnings.find((w) => w.nightKey === '2026-09-02')).toBeUndefined()
  })

  it('warns the other seven after grace when only patient arrived (omit disproved)', () => {
    const warnings = computeMissingTypeWarnings({
      drops: [
        {
          deliveryId: '09_02_2026_02_00_00',
          receivedAt: new Date('2026-09-02T02:05:00Z'),
          kind: 'patient',
        },
      ],
      now: new Date('2026-09-02T08:00:00Z'),
      graceHours: 6,
    })
    const night = warnings.find((w) => w.nightKey === '2026-09-02')
    expect(night?.noDrop).toBe(false)
    expect(night?.missingKinds).toEqual([
      'appointment',
      'sale',
      'line_item',
      'payment',
      'refund',
      'adjustment',
      'hearing_aid',
    ])
  })

  it('counts a late kind as present so that kind is not listed', () => {
    const warnings = computeMissingTypeWarnings({
      drops: [
        {
          deliveryId: '09_02_2026_02_00_00',
          receivedAt: new Date('2026-09-02T07:30:00Z'),
          kind: 'patient',
        },
      ],
      now: new Date('2026-09-02T08:00:00Z'),
      graceHours: 6,
    })
    const night = warnings.find((w) => w.nightKey === '2026-09-02')
    expect(night?.noDrop).toBe(false)
    expect(night?.missingKinds).not.toContain('patient')
  })

  it('does not warn for a historical night outside today and yesterday', () => {
    const warnings = computeMissingTypeWarnings({
      drops: [
        {
          deliveryId: '08_01_2026_02_00_00',
          receivedAt: new Date('2026-08-01T02:05:00Z'),
          kind: 'patient',
        },
      ],
      now: new Date('2026-09-02T08:00:00Z'),
      graceHours: 6,
    })
    expect(warnings.find((w) => w.nightKey === '2026-08-01')).toBeUndefined()
  })

  it('warns the other seven after grace when only appointment arrived', () => {
    const warnings = computeMissingTypeWarnings({
      drops: [
        {
          deliveryId: '09_02_2026_02_00_00',
          receivedAt: new Date('2026-09-02T02:05:00Z'),
          kind: 'appointment',
        },
      ],
      now: new Date('2026-09-02T08:00:00Z'),
      graceHours: 6,
    })
    const night = warnings.find((w) => w.nightKey === '2026-09-02')
    expect(night?.noDrop).toBe(false)
    expect(night?.missingKinds).toEqual([
      'patient',
      'sale',
      'line_item',
      'payment',
      'refund',
      'adjustment',
      'hearing_aid',
    ])
  })

  it('night-keys leftover MM_DD_YYYY and new YYYY_MM_DD stamps onto the same night', () => {
    const warnings = computeMissingTypeWarnings({
      drops: [
        {
          deliveryId: '09_04_2026_04_02_39',
          receivedAt: new Date('2026-09-04T04:10:00Z'),
          kind: 'patient',
        },
        {
          deliveryId: '2026_09_04_04_02_30',
          receivedAt: new Date('2026-09-04T04:10:00Z'),
          kind: 'line_item',
        },
      ],
      now: new Date('2026-09-04T08:00:00Z'),
      graceHours: 6,
    })
    const night = warnings.find((w) => w.nightKey === '2026-09-04')
    expect(night?.noDrop).toBe(false)
    expect(night?.missingKinds).toEqual([
      'appointment',
      'sale',
      'payment',
      'refund',
      'adjustment',
      'hearing_aid',
    ])
  })

  it('does not list a kind that has a header-only-equivalent ok drop', () => {
    const warnings = computeMissingTypeWarnings({
      drops: [
        {
          deliveryId: '09_02_2026_02_00_00',
          receivedAt: new Date('2026-09-02T02:05:00Z'),
          kind: 'refund',
        },
      ],
      now: new Date('2026-09-02T08:00:00Z'),
      graceHours: 6,
    })
    const night = warnings.find((w) => w.nightKey === '2026-09-02')
    expect(night?.noDrop).toBe(false)
    expect(night?.missingKinds).not.toContain('refund')
  })

  it('warns noDrop after grace when nothing arrived', () => {
    const warnings = computeMissingTypeWarnings({
      drops: [],
      now: new Date('2026-09-02T08:00:00Z'),
      graceHours: 6,
    })
    const night = warnings.find((w) => w.nightKey === '2026-09-02')
    expect(night?.noDrop).toBe(true)
    expect(night?.missingKinds).toHaveLength(8)
  })
})
