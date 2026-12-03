import { describe, expect, it } from 'vitest'
import { resolveVisitCalendarDate, visitAnchorDateForRow } from '../visitAnchorDate'

const httpEvening = new Date('2026-09-01T00:30:00.000Z')
const csvEarlyMorning = new Date('2026-09-01T00:30:00.000Z')

describe('visitAnchorDateForRow', () => {
  it('keeps the HTTP calendar date when a later CSV write loses the shared stamp', () => {
    const httpAt = new Date('2026-09-02T12:00:00.000Z')
    const csvAt = new Date('2026-09-01T00:00:00.000Z')
    expect(
      visitAnchorDateForRow(
        {
          scheduledAt: httpEvening,
          csvSourceUpdatedAt: csvAt,
          sharedFieldsSourceUpdatedAt: httpAt,
        },
        'America/Chicago',
      ),
    ).toBe('2026-08-31')
  })

  it('does not apply the clinic zone to a CSV-composed stamp an HTTP write failed to replace', () => {
    const csvAt = new Date('2026-09-03T12:00:00.000Z')
    expect(
      visitAnchorDateForRow(
        {
          scheduledAt: csvEarlyMorning,
          startedAt: new Date('2026-08-31T23:00:00.000Z'),
          csvSourceUpdatedAt: csvAt,
          sharedFieldsSourceUpdatedAt: csvAt,
        },
        'America/Chicago',
      ),
    ).toBe('2026-09-01')
  })

  it('keeps the clinic day of startedAt when CSV wins shared fields without a scheduled time', () => {
    const csvAt = new Date('2026-09-03T12:00:00.000Z')
    expect(
      visitAnchorDateForRow(
        {
          scheduledAt: null,
          startedAt: new Date('2026-09-01T04:30:00.000Z'),
          csvSourceUpdatedAt: csvAt,
          sharedFieldsSourceUpdatedAt: csvAt,
        },
        'America/Chicago',
      ),
    ).toBe('2026-08-31')
  })

  it('uses Central when an HTTP row has no location zone', () => {
    expect(
      visitAnchorDateForRow(
        {
          scheduledAt: new Date('2026-09-01T04:30:00.000Z'),
          sharedFieldsSourceUpdatedAt: new Date('2026-09-02T00:00:00.000Z'),
        },
        null,
      ),
    ).toBe('2026-08-31')
  })
})

describe('resolveVisitCalendarDate', () => {
  it('prefers stored visit_anchor_date string or DATE cell over the fallback instant', () => {
    const eveningUtc = new Date('2026-12-01T02:30:00.000Z')
    expect(resolveVisitCalendarDate('2026-11-29', eveningUtc, 'America/Chicago')).toBe('2026-11-29')
    expect(
      resolveVisitCalendarDate(new Date('2026-11-29T00:00:00.000Z'), eveningUtc, 'America/Chicago'),
    ).toBe('2026-11-29')
  })

  it('converts fallback anchor instants in the clinic zone and defaults to Central (never UTC)', () => {
    const chicagoEvening = new Date('2026-12-01T02:30:00.000Z') // 20:30 CST on Nov 30
    expect(resolveVisitCalendarDate(null, chicagoEvening, null)).toBe('2026-11-30')
    expect(resolveVisitCalendarDate(null, chicagoEvening, undefined)).toBe('2026-11-30')
    expect(resolveVisitCalendarDate(null, chicagoEvening, 'Not/A_Zone')).toBe('2026-11-30')
    expect(resolveVisitCalendarDate(null, '2026-12-01T02:30:00.000Z', null)).toBe('2026-11-30')

    // 2026-12-01T05:30:00Z is 00:30 EST (Dec 1) in New York and 21:30 PST (Nov 30) in Los Angeles.
    const coastSplit = new Date('2026-12-01T05:30:00.000Z')
    expect(resolveVisitCalendarDate(null, coastSplit, 'America/New_York')).toBe('2026-12-01')
    expect(resolveVisitCalendarDate(null, coastSplit, 'America/Los_Angeles')).toBe('2026-11-30')
  })

  it('preserves date-only fallback strings and returns null for missing or invalid inputs', () => {
    expect(resolveVisitCalendarDate(null, '2026-11-30', 'America/Chicago')).toBe('2026-11-30')
    expect(resolveVisitCalendarDate(null, null, 'America/Chicago')).toBeNull()
    expect(resolveVisitCalendarDate(null, 'not-a-date', 'America/Chicago')).toBeNull()
  })
})
