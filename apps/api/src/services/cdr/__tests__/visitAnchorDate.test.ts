import { describe, expect, it } from 'vitest'
import { visitAnchorDateForRow } from '../visitAnchorDate'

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
