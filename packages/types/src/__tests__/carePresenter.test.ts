import { describe, expect, it } from 'vitest'
import { calendarDateInZone, isSameDayContinuation } from '../api/carePresenter.js'
import {
  carePresenterSessionSchema,
  changeCarePresenterVisitRequestSchema,
  endCarePresenterSessionRequestSchema,
  providerToWallMessageSchema,
  wallToProviderMessageSchema,
} from '../schemas/carePresenter.js'

const NONCE = 'abcdefghijklmnop1234'

describe('same-day fitting continues the session (AC-44)', () => {
  const base = {
    currentPatientSlug: 'a'.repeat(24),
    nextPatientSlug: 'a'.repeat(24),
    currentCalendarDate: '2026-11-20',
    nextCalendarDate: '2026-11-20',
  }

  it('continues for the same patient on the same calendar day', () => {
    expect(isSameDayContinuation(base)).toBe(true)
  })

  it('ends for the same patient on a different day', () => {
    expect(isSameDayContinuation({ ...base, nextCalendarDate: '2026-11-21' })).toBe(false)
  })

  it('ends for a different patient on the same day', () => {
    expect(isSameDayContinuation({ ...base, nextPatientSlug: 'b'.repeat(24) })).toBe(false)
  })

  it('fails closed when a visit date is unknown', () => {
    expect(isSameDayContinuation({ ...base, nextCalendarDate: null })).toBe(false)
    expect(isSameDayContinuation({ ...base, currentCalendarDate: null })).toBe(false)
  })
})

describe('calendarDateInZone', () => {
  it('uses the location time zone, not UTC', () => {
    // 03:30 UTC on the 21st is still the evening of the 20th in Chicago.
    expect(calendarDateInZone('2026-11-21T03:30:00.000Z', 'America/Chicago')).toBe('2026-11-20')
    expect(calendarDateInZone('2026-11-21T03:30:00.000Z', 'UTC')).toBe('2026-11-21')
  })

  it('returns null for an invalid instant or zone', () => {
    expect(calendarDateInZone('not-a-date', 'UTC')).toBeNull()
    expect(calendarDateInZone('2026-11-21T03:30:00.000Z', 'Not/AZone')).toBeNull()
  })
})

describe('request schemas', () => {
  it('rejects an empty visit change body', () => {
    expect(changeCarePresenterVisitRequestSchema.safeParse({}).success).toBe(false)
  })

  it('does not let the browser report a server-only end reason', () => {
    expect(endCarePresenterSessionRequestSchema.safeParse({ reason: 'unknown' }).success).toBe(
      false,
    )
    expect(endCarePresenterSessionRequestSchema.safeParse({ reason: 'logout' }).success).toBe(true)
  })
})

describe('cross-window protocol', () => {
  it('rejects a render message without the patient label', () => {
    const r = providerToWallMessageSchema.safeParse({
      v: 1,
      type: 'render',
      nonce: NONCE,
      seq: 1,
      screenKey: 'test-a',
      viewModel: {},
    })
    expect(r.success).toBe(false)
  })

  it('rejects unknown message types and a missing nonce on commands', () => {
    expect(
      providerToWallMessageSchema.safeParse({ v: 1, type: 'eval', nonce: NONCE }).success,
    ).toBe(false)
    expect(providerToWallMessageSchema.safeParse({ v: 1, type: 'end' }).success).toBe(false)
  })

  it('keeps actingAs on a presenter session', () => {
    const parsed = carePresenterSessionSchema.safeParse({
      slug: 'a'.repeat(24),
      status: 'ended',
      patientSlug: 'b'.repeat(24),
      visit: {
        slug: 'c'.repeat(24),
        scheduledAt: null,
        calendarDate: null,
        appointmentTypeKey: null,
      },
      presenter: { slug: 'd'.repeat(24), displayName: 'Pat Provider' },
      actingAs: { slug: 'e'.repeat(24), displayName: 'Ada Target' },
      startedAt: '2026-03-10T16:00:00.000Z',
      endedAt: null,
      endReason: null,
      liveScreenKey: null,
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.actingAs?.displayName).toBe('Ada Target')
  })

  it('accepts a wall state report for a neutral wall', () => {
    const r = wallToProviderMessageSchema.safeParse({
      v: 1,
      type: 'state',
      nonce: null,
      showing: { kind: 'neutral' },
    })
    expect(r.success).toBe(true)
  })
})
