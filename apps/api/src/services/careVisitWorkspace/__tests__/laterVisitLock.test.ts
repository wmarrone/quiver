import { describe, expect, it, vi } from 'vitest'
import { isExcludedVisitStatus } from '../../cdr/visitStatus'
import { evaluateLaterVisitTakenPlace } from '../laterVisitLock'
import { validateResultsOutcomeTransition } from '../resultsOutcomeTransition'

describe('isExcludedVisitStatus (QVR-245)', () => {
  it('excludes canceled, no_show, rescheduled, and draft (trimmed, case-insensitive) and never excludes null', () => {
    for (const status of [
      'canceled',
      'no_show',
      'rescheduled',
      'draft',
      ' CANCELED ',
      'No_Show',
      'Rescheduled',
      'DRAFT',
    ]) {
      expect(isExcludedVisitStatus(status), `expected excluded: ${status}`).toBe(true)
    }

    for (const status of [
      null,
      undefined,
      '',
      '   ',
      'confirmed',
      'unconfirmed',
      'arrived',
      'ready',
      'completed',
    ]) {
      expect(isExcludedVisitStatus(status), `expected included: ${String(status)}`).toBe(false)
    }
  })
})

describe('evaluateLaterVisitTakenPlace (QVR-224-AC6c, FLO224P-7, FLO224P-7a)', () => {
  const currentVisit = {
    visitId: '100',
    visitAnchorAt: new Date('2026-11-30T15:00:00.000Z'), // 09:00 America/Chicago
    visitDate: '2026-11-30',
    timeZone: 'America/Chicago',
  }
  const nowSameDay = new Date('2026-11-30T18:00:00.000Z') // 12:00 America/Chicago

  it('fails closed (returns true) when current visit lacks anchor timestamp or date', () => {
    expect(evaluateLaterVisitTakenPlace({ ...currentVisit, visitDate: null }, [], nowSameDay)).toBe(
      true,
    )
    expect(
      evaluateLaterVisitTakenPlace({ ...currentVisit, visitAnchorAt: null }, [], nowSameDay),
    ).toBe(true)
  })

  it('FLO224P-7a same-day rule: locks on later start time when arrived, ready, or completed, and NOT when confirmed/unconfirmed', () => {
    for (const status of ['arrived', 'ready', 'completed']) {
      expect(
        evaluateLaterVisitTakenPlace(
          currentVisit,
          [
            {
              visitId: '101',
              visitAnchorAt: new Date('2026-11-30T17:00:00.000Z'), // 11:00 America/Chicago
              visitDate: '2026-11-30',
              status,
            },
          ],
          nowSameDay,
        ),
        `same-day later visit with status=${status} must lock`,
      ).toBe(true)
    }

    for (const status of [
      'confirmed',
      'unconfirmed',
      'canceled',
      'no_show',
      'rescheduled',
      'draft',
    ]) {
      expect(
        evaluateLaterVisitTakenPlace(
          currentVisit,
          [
            {
              visitId: '102',
              visitAnchorAt: new Date('2026-11-30T17:00:00.000Z'),
              visitDate: '2026-11-30',
              status,
            },
          ],
          nowSameDay,
        ),
        `same-day later visit with status=${status} must not lock`,
      ).toBe(false)
    }

    // Earlier start time on the same day must never lock, even if completed.
    expect(
      evaluateLaterVisitTakenPlace(
        currentVisit,
        [
          {
            visitId: '103',
            visitAnchorAt: new Date('2026-11-30T14:00:00.000Z'), // 08:00 America/Chicago
            visitDate: '2026-11-30',
            status: 'completed',
          },
        ],
        nowSameDay,
      ),
    ).toBe(false)
  })

  it('locks for a later visit on a past calendar day (R3 rule) unless canceled/no_show/rescheduled/draft', () => {
    const pastVisit = {
      visitId: '200',
      visitAnchorAt: new Date('2026-11-10T15:00:00.000Z'),
      visitDate: '2026-11-10',
      timeZone: 'America/Chicago',
    }
    const today = new Date('2026-11-30T18:00:00.000Z')

    // Past later visit whose status was never updated ('confirmed') still locks.
    expect(
      evaluateLaterVisitTakenPlace(
        pastVisit,
        [
          {
            visitId: '201',
            visitAnchorAt: new Date('2026-11-20T15:00:00.000Z'),
            visitDate: '2026-11-20',
            status: 'confirmed',
          },
        ],
        today,
      ),
    ).toBe(true)

    for (const status of ['canceled', 'no_show', 'rescheduled', 'draft']) {
      expect(
        evaluateLaterVisitTakenPlace(
          pastVisit,
          [
            {
              visitId: '202',
              visitAnchorAt: new Date('2026-11-20T15:00:00.000Z'),
              visitDate: '2026-11-20',
              status,
            },
          ],
          today,
        ),
      ).toBe(false)
    }

    // Later visit scheduled for TODAY (not yet arrived) does NOT lock; once arrived it DOES lock.
    expect(
      evaluateLaterVisitTakenPlace(
        pastVisit,
        [
          {
            visitId: '203',
            visitAnchorAt: new Date('2026-11-30T20:00:00.000Z'),
            visitDate: '2026-11-30',
            status: 'confirmed',
          },
        ],
        today,
      ),
    ).toBe(false)
    expect(
      evaluateLaterVisitTakenPlace(
        pastVisit,
        [
          {
            visitId: '204',
            visitAnchorAt: new Date('2026-11-30T20:00:00.000Z'),
            visitDate: '2026-11-30',
            status: 'arrived',
          },
        ],
        today,
      ),
    ).toBe(true)

    // Future scheduled visit never locks.
    expect(
      evaluateLaterVisitTakenPlace(
        pastVisit,
        [
          {
            visitId: '205',
            visitAnchorAt: new Date('2026-12-10T15:00:00.000Z'),
            visitDate: '2026-12-10',
            status: 'confirmed',
          },
        ],
        today,
      ),
    ).toBe(false)

    // Candidate without visitDate derives date from visitAnchorAt; earlier date, self, null-date/null-anchor, and same-day null-anchor never lock.
    expect(
      evaluateLaterVisitTakenPlace(
        pastVisit,
        [
          {
            visitId: '200',
            visitAnchorAt: new Date('2026-11-10T16:00:00.000Z'),
            visitDate: '2026-11-10',
            status: 'completed',
          },
          { visitId: '206', visitAnchorAt: null, visitDate: null, status: 'completed' },
          {
            visitId: '207',
            visitAnchorAt: new Date('2026-11-05T15:00:00.000Z'),
            visitDate: '2026-11-05',
            status: 'completed',
          },
          { visitId: '208', visitAnchorAt: null, visitDate: '2026-11-10', status: 'completed' },
        ],
        today,
      ),
    ).toBe(false)

    expect(
      evaluateLaterVisitTakenPlace(
        pastVisit,
        [
          {
            visitId: '209',
            visitAnchorAt: new Date('2026-11-22T15:00:00.000Z'),
            visitDate: null,
            status: null,
          },
        ],
        today,
      ),
    ).toBe(true)
  })
})

describe('validateResultsOutcomeTransition (QVR-224-AC6c, Bob d8047d9a #1, BH224P-4)', () => {
  const savedReferral = {
    schemaVersion: 1 as const,
    outcome: 'medicalReferral' as const,
    reasonCode: 'asymmetric_or_one_sided_hearing_loss' as const,
    summaryNote: null,
    medicalClearanceReceived: false,
    referralRemovedReason: null,
  }

  it('rejects removing a saved medicalReferral without referralRemovedReason', async () => {
    const res = await validateResultsOutcomeTransition({
      previousRaw: savedReferral,
      nextPayload: {
        schemaVersion: 1,
        outcome: 'proceedsToRecommendation',
        reasonCode: null,
        summaryNote: null,
        medicalClearanceReceived: false,
        referralRemovedReason: null,
      },
      getHasLaterVisitTakenPlace: vi.fn(async () => false),
      getActivePriorHoldVisitSlug: vi.fn(async () => null),
    })
    expect(res).toMatchObject({ kind: 'rejected', code: 'REFERRAL_REMOVAL_REASON_REQUIRED' })
  })

  it('rejects entered_in_error when a later visit has taken place, and allows clearance_received', async () => {
    const locked = await validateResultsOutcomeTransition({
      previousRaw: savedReferral,
      nextPayload: {
        schemaVersion: 1,
        outcome: 'proceedsToRecommendation',
        reasonCode: null,
        summaryNote: null,
        medicalClearanceReceived: false,
        referralRemovedReason: 'entered_in_error',
      },
      getHasLaterVisitTakenPlace: vi.fn(async () => true),
      getActivePriorHoldVisitSlug: vi.fn(async () => null),
    })
    expect(locked).toMatchObject({ kind: 'rejected', code: 'REFERRAL_ERROR_CORRECTION_LOCKED' })

    const cleared = await validateResultsOutcomeTransition({
      previousRaw: savedReferral,
      nextPayload: {
        schemaVersion: 1,
        outcome: 'proceedsToRecommendation',
        reasonCode: null,
        summaryNote: null,
        medicalClearanceReceived: false,
        referralRemovedReason: 'clearance_received',
      },
      getHasLaterVisitTakenPlace: vi.fn(async () => true),
      getActivePriorHoldVisitSlug: vi.fn(async () => 'vis-earlier-hold'),
    })
    expect(cleared).toEqual({
      kind: 'ok',
      referralTransition: 'cleared_medical_clearance',
      clearedPriorHoldVisitSlug: 'vis-earlier-hold',
    })
  })

  it('Bob d8047d9a #1: preserves a saved removal marker across note edits and rejects dropping/changing it', async () => {
    for (const savedReason of ['entered_in_error', 'clearance_received'] as const) {
      const previous = {
        schemaVersion: 1,
        outcome: 'proceedsToRecommendation',
        reasonCode: null,
        summaryNote: 'Initial note',
        medicalClearanceReceived: false,
        referralRemovedReason: savedReason,
      }

      // Editing summaryNote while keeping saved referralRemovedReason succeeds.
      const kept = await validateResultsOutcomeTransition({
        previousRaw: previous,
        nextPayload: { ...previous, summaryNote: 'Updated follow-up note' },
        getHasLaterVisitTakenPlace: vi.fn(async () => true),
        getActivePriorHoldVisitSlug: vi.fn(async () => null),
      })
      expect(kept).toEqual({ kind: 'ok' })

      // Dropping referralRemovedReason to null while staying non-medicalReferral is rejected.
      const dropped = await validateResultsOutcomeTransition({
        previousRaw: previous,
        nextPayload: { ...previous, summaryNote: 'Updated note', referralRemovedReason: null },
        getHasLaterVisitTakenPlace: vi.fn(async () => false),
        getActivePriorHoldVisitSlug: vi.fn(async () => null),
      })
      expect(dropped).toMatchObject({ kind: 'rejected', code: 'INVALID_SECTION_PAYLOAD' })

      // Returning outcome to medicalReferral clears referralRemovedReason to null cleanly.
      const returnedToReferral = await validateResultsOutcomeTransition({
        previousRaw: previous,
        nextPayload: savedReferral,
        getHasLaterVisitTakenPlace: vi.fn(async () => true),
        getActivePriorHoldVisitSlug: vi.fn(async () => null),
      })
      expect(returnedToReferral).toEqual({ kind: 'ok' })
    }
  })

  it('rejects fabricating referralRemovedReason when visit had no saved medicalReferral', async () => {
    const res = await validateResultsOutcomeTransition({
      previousRaw: null,
      nextPayload: {
        schemaVersion: 1,
        outcome: 'proceedsToRecommendation',
        reasonCode: null,
        summaryNote: null,
        medicalClearanceReceived: false,
        referralRemovedReason: 'entered_in_error',
      },
      getHasLaterVisitTakenPlace: vi.fn(async () => false),
      getActivePriorHoldVisitSlug: vi.fn(async () => null),
    })
    expect(res).toMatchObject({ kind: 'rejected', code: 'INVALID_SECTION_PAYLOAD' })
  })

  it('records cleared_prior_hold when checking medicalClearanceReceived against an active earlier hold', async () => {
    const res = await validateResultsOutcomeTransition({
      previousRaw: null,
      nextPayload: {
        schemaVersion: 1,
        outcome: 'proceedsToRecommendation',
        reasonCode: null,
        summaryNote: null,
        medicalClearanceReceived: true,
        referralRemovedReason: null,
      },
      getHasLaterVisitTakenPlace: vi.fn(async () => false),
      getActivePriorHoldVisitSlug: vi.fn(async () => 'vis-earlier-hold'),
    })
    expect(res).toEqual({
      kind: 'ok',
      referralTransition: 'cleared_prior_hold',
      clearedPriorHoldVisitSlug: 'vis-earlier-hold',
    })
  })

  it('handles unparseable next/previous payloads and clearance with no active prior hold', async () => {
    expect(
      await validateResultsOutcomeTransition({
        previousRaw: { corrupt: true },
        nextPayload: { corrupt: true },
        getHasLaterVisitTakenPlace: vi.fn(async () => false),
        getActivePriorHoldVisitSlug: vi.fn(async () => null),
      }),
    ).toEqual({ kind: 'ok' })

    expect(
      await validateResultsOutcomeTransition({
        previousRaw: savedReferral,
        nextPayload: {
          schemaVersion: 1,
          outcome: 'proceedsToRecommendation',
          reasonCode: null,
          summaryNote: null,
          medicalClearanceReceived: false,
          referralRemovedReason: 'clearance_received',
        },
        getHasLaterVisitTakenPlace: vi.fn(async () => false),
        getActivePriorHoldVisitSlug: vi.fn(async () => null),
      }),
    ).toEqual({ kind: 'ok', referralTransition: 'cleared_medical_clearance' })

    expect(
      await validateResultsOutcomeTransition({
        previousRaw: { corrupt: true },
        nextPayload: {
          schemaVersion: 1,
          outcome: 'proceedsToRecommendation',
          reasonCode: null,
          summaryNote: null,
          medicalClearanceReceived: true,
          referralRemovedReason: null,
        },
        getHasLaterVisitTakenPlace: vi.fn(async () => false),
        getActivePriorHoldVisitSlug: vi.fn(async () => null),
      }),
    ).toEqual({ kind: 'ok' })
  })
})
