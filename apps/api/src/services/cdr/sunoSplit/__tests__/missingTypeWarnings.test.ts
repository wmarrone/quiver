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

  it('warns after grace when a type did not arrive, regardless of row counts', () => {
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
    expect(night).toBeDefined()
    expect(night?.noDrop).toBe(false)
    expect(night?.missingKinds).toContain('refund')
    expect(night?.missingKinds).toContain('adjustment')
    expect(night?.missingKinds).toContain('hearing_aid')
    expect(night?.missingKinds).not.toContain('patient')
  })

  it('does not warn for a kind that arrived late but before read time after grace', () => {
    const warnings = computeMissingTypeWarnings({
      drops: [
        {
          deliveryId: '09_02_2026_02_00_00',
          receivedAt: new Date('2026-09-02T07:30:00Z'),
          kind: 'patient',
        },
        {
          deliveryId: '09_02_2026_02_00_00',
          receivedAt: new Date('2026-09-02T07:31:00Z'),
          kind: 'appointment',
        },
        {
          deliveryId: '09_02_2026_02_00_00',
          receivedAt: new Date('2026-09-02T07:32:00Z'),
          kind: 'sale',
        },
        {
          deliveryId: '09_02_2026_02_00_00',
          receivedAt: new Date('2026-09-02T07:33:00Z'),
          kind: 'line_item',
        },
        {
          deliveryId: '09_02_2026_02_00_00',
          receivedAt: new Date('2026-09-02T07:34:00Z'),
          kind: 'payment',
        },
        {
          deliveryId: '09_02_2026_02_00_00',
          receivedAt: new Date('2026-09-02T07:35:00Z'),
          kind: 'refund',
        },
        {
          deliveryId: '09_02_2026_02_00_00',
          receivedAt: new Date('2026-09-02T07:36:00Z'),
          kind: 'adjustment',
        },
        {
          deliveryId: '09_02_2026_02_00_00',
          receivedAt: new Date('2026-09-02T07:37:00Z'),
          kind: 'hearing_aid',
        },
      ],
      now: new Date('2026-09-02T08:00:00Z'),
      graceHours: 6,
    })
    expect(warnings.filter((w) => w.nightKey === '2026-09-02')).toEqual([])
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

  it('treats a night with only a non-patient kind as still missing patient (failed drops are omitted by the store)', () => {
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
    expect(night?.missingKinds).toContain('patient')
    expect(night?.missingKinds).not.toContain('appointment')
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
    expect(night).toBeDefined()
    expect(night?.missingKinds).not.toContain('patient')
    expect(night?.missingKinds).not.toContain('line_item')
    expect(night?.missingKinds).toContain('hearing_aid')
  })

  it('warns no nightly drop when grace has elapsed and nothing arrived', () => {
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
