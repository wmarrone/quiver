import { describe, expect, it } from 'vitest'
import { lastCompletedMonthEnd, trailingMonthWindow } from '../vcpTrailingWindow'

describe('vcpTrailingWindow', () => {
  it('anchors to the last completed Chicago calendar month', () => {
    const asOf = new Date('2026-06-04T15:00:00.000Z')
    const end = lastCompletedMonthEnd(asOf)
    expect(end.toISOString()).toBe('2026-05-31T23:59:59.999Z')
  })

  it('computes T3 window ending at last completed month', () => {
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    expect(window.periodStart).toBe('2026-03-01')
    expect(window.periodEnd).toBe('2026-05-31')
    expect(window.startInclusive.toISOString()).toBe('2026-03-01T00:00:00.000Z')
    expect(window.endExclusive.toISOString()).toBe('2026-06-01T00:00:00.000Z')
    expect(window.startDateInclusive).toBe('2026-03-01')
    expect(window.endDateExclusive).toBe('2026-06-01')
  })

  it('keeps August open at 7:01pm Chicago on Aug 31', () => {
    const asOf = new Date('2026-09-01T00:01:00.000Z')
    const end = lastCompletedMonthEnd(asOf)
    expect(end.toISOString()).toBe('2026-07-31T23:59:59.999Z')
  })

  it('computes T12 window ending at last completed month', () => {
    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))
    expect(window.periodStart).toBe('2025-06-01')
    expect(window.periodEnd).toBe('2026-05-31')
  })

  it('handles January anchor across year boundary for T3', () => {
    const window = trailingMonthWindow('T3', new Date('2026-02-10T00:00:00.000Z'))
    expect(window.periodStart).toBe('2025-11-01')
    expect(window.periodEnd).toBe('2026-01-31')
  })

  it('counts sales through the as-of day in Central time', () => {
    // 9 p.m. Central on Dec 4 is already Dec 5 in UTC.
    expect(trailingMonthWindow('T3', new Date('2026-12-05T03:00:00.000Z'))).toMatchObject({
      salesThroughDateExclusive: '2026-12-05',
    })
    expect(trailingMonthWindow('T3', new Date('2026-12-31T23:30:00.000Z'))).toMatchObject({
      salesThroughDateExclusive: '2027-01-01',
    })
  })
})
