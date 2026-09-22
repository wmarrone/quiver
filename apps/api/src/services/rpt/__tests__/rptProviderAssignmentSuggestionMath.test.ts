import { describe, expect, it } from 'vitest'
import {
  computeWeekdayEnvelopes,
  guessQuiverAppointmentTypeKey,
  operatingScheduleKeyForCountedDays,
  twelveWeekWindow,
  visitClockSource,
  visitToEnvelopePoint,
  weeklyHoursFromWindows,
  type SuggestionVisitRow,
} from '../rptProviderAssignmentSuggestionMath'
import { assignmentRangesOverlap } from '../rptProviderAssignmentOverlap'
import { mergeLocationHours } from '../rptProviderAssignmentSuggestionService'

function csvVisit(iso: string, endIso?: string): SuggestionVisitRow {
  return {
    locationId: 1,
    providerEhrUserId: 9,
    scheduledAt: new Date(iso),
    scheduledEndAt: endIso != null ? new Date(endIso) : null,
    appointmentTypeId: 1,
    apiSourceUpdatedAt: null,
    csvSourceUpdatedAt: new Date('2026-08-01T00:00:00.000Z'),
    sharedFieldsSourceUpdatedAt: new Date('2026-08-01T00:00:00.000Z'),
    defaultDurationSeconds: 3600,
  }
}

function apiVisit(iso: string, endIso?: string): SuggestionVisitRow {
  return {
    locationId: 1,
    providerEhrUserId: 9,
    scheduledAt: new Date(iso),
    scheduledEndAt: endIso != null ? new Date(endIso) : null,
    appointmentTypeId: 1,
    apiSourceUpdatedAt: new Date('2026-08-02T00:00:00.000Z'),
    csvSourceUpdatedAt: new Date('2026-08-01T00:00:00.000Z'),
    sharedFieldsSourceUpdatedAt: new Date('2026-08-02T00:00:00.000Z'),
    defaultDurationSeconds: 3600,
  }
}

describe('visitClockSource', () => {
  it('treats a null API stamp as CSV-won', () => {
    expect(
      visitClockSource({
        apiSourceUpdatedAt: null,
        csvSourceUpdatedAt: new Date('2026-08-01T00:00:00.000Z'),
        sharedFieldsSourceUpdatedAt: new Date('2026-08-01T00:00:00.000Z'),
      }),
    ).toBe('csv')
  })

  it('uses shared_fields_source_updated_at when both stamps exist', () => {
    expect(
      visitClockSource({
        apiSourceUpdatedAt: new Date('2026-08-02T00:00:00.000Z'),
        csvSourceUpdatedAt: new Date('2026-08-01T00:00:00.000Z'),
        sharedFieldsSourceUpdatedAt: new Date('2026-08-01T00:00:00.000Z'),
      }),
    ).toBe('csv')
    expect(
      visitClockSource({
        apiSourceUpdatedAt: new Date('2026-08-02T00:00:00.000Z'),
        csvSourceUpdatedAt: new Date('2026-08-01T00:00:00.000Z'),
        sharedFieldsSourceUpdatedAt: new Date('2026-08-02T00:00:00.000Z'),
      }),
    ).toBe('api')
  })
})

describe('channel-aware clocks', () => {
  it('reads a nightly-file 14:00Z instant as 9:00 Chicago, matching the API instant', () => {
    const csv = visitToEnvelopePoint(csvVisit('2026-09-01T14:00:00.000Z', '2026-09-01T22:00:00.000Z'), 'America/Chicago')
    const api = visitToEnvelopePoint(apiVisit('2026-09-01T14:00:00.000Z', '2026-09-01T22:00:00.000Z'), 'America/Chicago')
    expect(csv.startMinutes).toBe(9 * 60)
    expect(api.startMinutes).toBe(9 * 60)
    expect(csv.endMinutes).toBe(17 * 60)
    expect(api.endMinutes).toBe(17 * 60)
  })

  it('converts a nightly-file instant through the location zone', () => {
    const csv = visitToEnvelopePoint(csvVisit('2026-09-01T14:00:00.000Z', '2026-09-01T21:30:00.000Z'), 'America/Chicago')
    expect(csv.startMinutes).toBe(9 * 60)
    expect(csv.endMinutes).toBe(16 * 60 + 30)
  })

  it('keeps local clock times on both sides of the November DST change', () => {
    const before = visitToEnvelopePoint(apiVisit('2026-10-30T14:00:00.000Z', '2026-10-30T22:00:00.000Z'), 'America/Chicago')
    const after = visitToEnvelopePoint(apiVisit('2026-11-02T15:00:00.000Z', '2026-11-02T23:00:00.000Z'), 'America/Chicago')
    expect(before.startMinutes).toBe(9 * 60)
    expect(after.startMinutes).toBe(9 * 60)
    expect(before.weekday).toBe(5)
    expect(after.weekday).toBe(1)
  })

  it('shifts an API-won row when the zone is Pacific rather than Central', () => {
    const chicago = visitToEnvelopePoint(apiVisit('2026-09-01T14:00:00.000Z', '2026-09-01T22:00:00.000Z'), 'America/Chicago')
    const la = visitToEnvelopePoint(apiVisit('2026-09-01T14:00:00.000Z', '2026-09-01T22:00:00.000Z'), 'America/Los_Angeles')
    expect(chicago.startMinutes).toBe(9 * 60)
    expect(la.startMinutes).toBe(7 * 60)
  })
})

describe('weekday envelopes', () => {
  it('sums Mon 08:00–17:00 and Wed 08:00–12:00 to 13 hours', () => {
    const points = [
      ...Array.from({ length: 4 }, (_, week) => {
        const point = visitToEnvelopePoint(
          csvVisit(`2026-06-01T13:00:00.000Z`, `2026-06-01T22:00:00.000Z`),
          'America/Chicago',
        )
        return { ...point, weekKey: `2026-06-${String(1 + week * 7).padStart(2, '0')}` }
      }),
      ...Array.from({ length: 4 }, (_, week) => {
        const point = visitToEnvelopePoint(
          csvVisit(`2026-06-03T13:00:00.000Z`, `2026-06-03T17:00:00.000Z`),
          'America/Chicago',
        )
        return { ...point, weekKey: `2026-06-${String(1 + week * 7).padStart(2, '0')}` }
      }),
    ]
    const windows = computeWeekdayEnvelopes(points)
    expect(windows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ dayOfWeek: 1, opensAt: '08:00', closesAt: '17:00' }),
        expect.objectContaining({ dayOfWeek: 3, opensAt: '08:00', closesAt: '12:00' }),
      ]),
    )
    expect(weeklyHoursFromWindows(windows)).toBe(13)
  })

  it('drops a weekday seen in only 3 of 12 weeks', () => {
    const points = [0, 1, 2].map((week) => ({
      weekday: 6,
      weekKey: `2026-06-${String(6 + week * 7).padStart(2, '0')}`,
      startMinutes: 9 * 60,
      endMinutes: 12 * 60,
      noEndStamp: false,
    }))
    expect(computeWeekdayEnvelopes(points)).toEqual([])
  })

  it('keeps the earliest 07:30 start on a counted weekday', () => {
    const points = Array.from({ length: 4 }, (_, week) => ({
      weekday: 1,
      weekKey: `2026-06-${String(1 + week * 7).padStart(2, '0')}`,
      startMinutes: week === 0 ? 7 * 60 + 30 : 8 * 60,
      endMinutes: 17 * 60,
      noEndStamp: false,
    }))
    expect(computeWeekdayEnvelopes(points)[0]).toMatchObject({ opensAt: '07:30', closesAt: '17:00' })
  })

  it('caps an overnight finish at 24:00 and does not open the next weekday', () => {
    const point = visitToEnvelopePoint(
      csvVisit('2026-09-02T03:00:00.000Z', '2026-09-02T06:00:00.000Z'),
      'America/Chicago',
    )
    expect(point.weekday).toBe(2)
    expect(point.endMinutes).toBe(24 * 60)
    const windows = computeWeekdayEnvelopes(
      Array.from({ length: 4 }, (_, week) => ({ ...point, weekKey: `w${week}` })),
    )
    expect(windows).toHaveLength(1)
    expect(windows[0]?.closesAt).toBe('24:00')
  })

  it('counts a visit with no end stamp toward opensAt only', () => {
    const point = visitToEnvelopePoint(
      {
        ...csvVisit('2026-09-01T14:00:00.000Z'),
        scheduledEndAt: null,
        defaultDurationSeconds: null,
      },
      'America/Chicago',
    )
    expect(point.noEndStamp).toBe(true)
    expect(point.endMinutes).toBeNull()
    const windows = computeWeekdayEnvelopes(
      Array.from({ length: 4 }, (_, week) => ({ ...point, weekKey: `w${week}` })),
    )
    expect(windows[0]).toMatchObject({ opensAt: '09:00', closesAt: null })
  })
})

describe('guessQuiverAppointmentTypeKey', () => {
  it('maps hearing-test names and leaves follow-up unmapped', () => {
    expect(guessQuiverAppointmentTypeKey('Hearing Test')).toBe('testing')
    expect(guessQuiverAppointmentTypeKey('Test and Fit')).toBe('test_and_fit')
    expect(guessQuiverAppointmentTypeKey('Test & Fit')).toBe('test_and_fit')
    expect(guessQuiverAppointmentTypeKey('HA Fitting')).toBe('fitting')
    expect(guessQuiverAppointmentTypeKey('Follow-up')).toBeNull()
    expect(guessQuiverAppointmentTypeKey('Evaluation')).toBeNull()
    expect(guessQuiverAppointmentTypeKey('Diagnostic')).toBeNull()
  })
})

describe('assignmentRangesOverlap', () => {
  it('detects overlapping open-ended ranges', () => {
    expect(assignmentRangesOverlap('2026-01-01', null, '2026-03-01', null)).toBe(true)
    expect(assignmentRangesOverlap('2026-01-01', '2026-01-31', '2026-02-01', null)).toBe(false)
    expect(assignmentRangesOverlap('2026-02-01', null, '2026-01-01', '2026-01-31')).toBe(false)
  })
})

describe('mergeLocationHours', () => {
  it('keeps Saturday and an untouched Monday lunch split', () => {
    const existing = [
      { dayOfWeek: 1, opensAt: '08:00', closesAt: '12:00', isClosed: false },
      { dayOfWeek: 1, opensAt: '13:00', closesAt: '17:00', isClosed: false },
      { dayOfWeek: 6, opensAt: '09:00', closesAt: '12:00', isClosed: false },
    ]
    const proposed = [
      { dayOfWeek: 2, opensAt: '08:00', closesAt: '17:00', isClosed: false },
    ]
    const merged = mergeLocationHours(existing, proposed)
    expect(merged.filter((h) => h.dayOfWeek === 6)).toHaveLength(1)
    expect(merged.filter((h) => h.dayOfWeek === 1)).toHaveLength(2)
    expect(merged.filter((h) => h.dayOfWeek === 2)).toEqual([
      { dayOfWeek: 2, opensAt: '08:00', closesAt: '17:00', isClosed: false },
    ])
  })
})

describe('operatingScheduleKeyForCountedDays', () => {
  it('maps five counted weekdays to full-time and two to part-time', () => {
    expect(operatingScheduleKeyForCountedDays(5)).toBe('full_time')
    expect(operatingScheduleKeyForCountedDays(2)).toBe('part_time')
    expect(operatingScheduleKeyForCountedDays(0)).toBeNull()
  })
})

describe('twelveWeekWindow', () => {
  it('ends at local Monday 00:00 of the current week', () => {
    const asOf = new Date('2026-09-16T18:30:00.000Z')
    const window = twelveWeekWindow(asOf, 'America/Chicago')
    expect(window.endExclusive.toISOString()).toBe('2026-09-14T05:00:00.000Z')
  })

  it('starts on local Monday 00:00 twelve weeks earlier across the fall-back change', () => {
    const asOf = new Date('2026-11-04T15:00:00.000Z')
    const window = twelveWeekWindow(asOf, 'America/Chicago')
    expect(window.endExclusive.toISOString()).toBe('2026-11-02T06:00:00.000Z')
    expect(window.startInclusive.toISOString()).toBe('2026-08-10T05:00:00.000Z')
  })
})
