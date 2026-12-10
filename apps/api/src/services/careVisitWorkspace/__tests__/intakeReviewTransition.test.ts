import {
  INTAKE_REVIEW_HISTORY_MAX_EVENTS,
  intakeReviewStoredSectionSchema,
  type IntakeReviewStoredSection,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { validateIntakeReviewTransition } from '../intakeReviewTransition'
import type { CareVisitWorkspaceActor } from '../referralClearancePolicy'
import type { SectionTransitionContext } from '../sectionTransitionRegistry'

const PROVIDER: CareVisitWorkspaceActor = {
  homeUserId: 10,
  homeRoleKeys: ['practice_provider'],
  actingAsUserId: null,
}

const PCC: CareVisitWorkspaceActor = {
  homeUserId: 20,
  homeRoleKeys: ['practice_pcc'],
  actingAsUserId: null,
}

const IMPERSONATED_PROVIDER: CareVisitWorkspaceActor = {
  homeUserId: 10,
  homeRoleKeys: ['practice_provider'],
  actingAsUserId: 42,
}

const NOW_1 = '2026-12-10T09:00:00.000Z'
const NOW_2 = '2026-12-10T09:30:00.000Z'
const NOW_3 = '2026-12-10T10:00:00.000Z'

function makeCtx(
  overrides: Partial<SectionTransitionContext> & { nextPayload: unknown },
): SectionTransitionContext {
  return {
    previousRaw: null,
    otherSectionsRaw: {},
    actor: PROVIDER,
    nowIso: NOW_1,
    getHasLaterVisitTakenPlace: async () => false,
    getActivePriorHoldVisitSlug: async () => null,
    verifyPatientIntakeSnapshot: async () => true,
    resolveActorDisplayNames: async () =>
      new Map([
        [10, 'Dr. Pat Example'],
        [20, 'Sam Sample'],
        [42, 'Practice Staff'],
      ]),
    ...overrides,
  }
}

function makeHeldStored(
  overrides: Partial<IntakeReviewStoredSection> = {},
): IntakeReviewStoredSection {
  return {
    schemaVersion: 1,
    hold: {
      kind: 'held',
      reasonCode: 'asymmetric_or_one_sided_hearing_loss',
      note: 'Initial note',
      recordedAt: NOW_1,
      recordedByUserId: 10,
      recordedActingAsUserId: null,
      updatedAt: NOW_1,
      updatedByUserId: 10,
      updatedActingAsUserId: null,
    },
    review: null,
    history: [
      {
        eventType: 'hold_recorded',
        occurredAt: NOW_1,
        actorUserId: 10,
        actingAsUserId: null,
      },
    ],
    ...overrides,
  }
}

describe('QVR-222 Section 4a: validateIntakeReviewTransition (T1–T10, X1–X4, P-1..P-5)', () => {
  it('T1: records a new hold with server-owned who/when (ignoring forged client stamps)', async () => {
    const decision = await validateIntakeReviewTransition(
      makeCtx({
        actor: PCC,
        nowIso: NOW_1,
        nextPayload: {
          schemaVersion: 1,
          hold: {
            kind: 'held',
            reasonCode: 'other_medical_concern',
            note: 'Patient reports sudden vertigo.',
            recordedAt: '1999-01-01T00:00:00.000Z',
            recordedByDisplayName: 'Dr. Forged',
            recordedByUserId: 9999,
          },
          review: null,
        },
      }),
    )
    expect(decision.kind).toBe('ok')
    if (decision.kind !== 'ok') return
    expect(decision.referralTransition).toBe('hold_recorded')
    const stored = intakeReviewStoredSectionSchema.parse(decision.payloadToStore)
    expect(stored.hold).toEqual({
      kind: 'held',
      reasonCode: 'other_medical_concern',
      note: 'Patient reports sudden vertigo.',
      recordedAt: NOW_1,
      recordedByUserId: 20,
      recordedActingAsUserId: null,
      updatedAt: NOW_1,
      updatedByUserId: 20,
      updatedActingAsUserId: null,
    })
    expect(stored.history).toEqual([
      {
        eventType: 'hold_recorded',
        occurredAt: NOW_1,
        actorUserId: 20,
        actingAsUserId: null,
      },
    ])
  })

  it('T2: edits hold reason or note while preserving original recordedAt ("since")', async () => {
    const prev = makeHeldStored()
    const decision = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: prev,
        actor: PCC,
        nowIso: NOW_2,
        nextPayload: {
          schemaVersion: 1,
          hold: {
            kind: 'held',
            reasonCode: 'ear_pain_drainage_or_infection',
            note: 'Updated note.',
            recordedAt: '2000-01-01T00:00:00.000Z',
          },
          review: null,
        },
      }),
    )
    expect(decision.kind).toBe('ok')
    if (decision.kind !== 'ok') return
    expect(decision.referralTransition).toBe('hold_edited')
    const stored = intakeReviewStoredSectionSchema.parse(decision.payloadToStore)
    expect(stored.hold.kind).toBe('held')
    if (stored.hold.kind === 'held') {
      expect(stored.hold.recordedAt).toBe(NOW_1)
      expect(stored.hold.recordedByUserId).toBe(10)
      expect(stored.hold.updatedAt).toBe(NOW_2)
      expect(stored.hold.updatedByUserId).toBe(20)
    }
    expect(stored.history).toHaveLength(2)
    expect(stored.history[0]?.eventType).toBe('hold_edited')
    expect(stored.history[1]?.eventType).toBe('hold_recorded')
  })

  it('T3: removes hold as entered_in_error when allowed and refuses once a later visit took place', async () => {
    const prev = makeHeldStored()
    const locked = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: prev,
        nowIso: NOW_2,
        getHasLaterVisitTakenPlace: async () => true,
        nextPayload: { schemaVersion: 1, hold: { kind: 'removed_in_error' }, review: null },
      }),
    )
    expect(locked).toMatchObject({
      kind: 'rejected',
      status: 400,
      code: 'REFERRAL_ERROR_CORRECTION_LOCKED',
    })

    const allowed = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: prev,
        nowIso: NOW_2,
        getHasLaterVisitTakenPlace: async () => false,
        nextPayload: { schemaVersion: 1, hold: { kind: 'removed_in_error' }, review: null },
      }),
    )
    expect(allowed.kind).toBe('ok')
    if (allowed.kind !== 'ok') return
    expect(allowed.referralTransition).toBe('removed_entered_in_error')
    const stored = intakeReviewStoredSectionSchema.parse(allowed.payloadToStore)
    expect(stored.hold.kind).toBe('removed_in_error')
    expect(stored.history[0]?.eventType).toBe('removed_entered_in_error')
    expect(stored.history[1]?.eventType).toBe('hold_recorded')
  })

  it('T4 & X3 & P-3: clears this visit hold and also clears active carried hold, setting slug server-side', async () => {
    const prev = makeHeldStored()
    // Single hold (no prior hold)
    const single = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: prev,
        nowIso: NOW_2,
        getActivePriorHoldVisitSlug: async () => null,
        nextPayload: {
          schemaVersion: 1,
          hold: {
            kind: 'cleared',
            clearedSource: 'both',
            clearedPriorHoldVisitSlug: 'forged-visit-slug',
          },
          review: null,
        },
      }),
    )
    expect(single.kind).toBe('ok')
    if (single.kind !== 'ok') return
    expect(single.referralTransition).toBe('cleared_medical_clearance')
    expect(single.clearedPriorHoldVisitSlug).toBeUndefined()
    const singleStored = intakeReviewStoredSectionSchema.parse(single.payloadToStore)
    expect(singleStored.hold).toMatchObject({
      kind: 'cleared',
      clearedSource: 'this_visit_hold',
      clearedPriorHoldVisitSlug: null,
    })

    // X3: both this visit's hold and a carried-forward hold active -> emits both audit values + real slug
    const both = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: prev,
        nowIso: NOW_2,
        getActivePriorHoldVisitSlug: async () => 'real-prior-visit-slug',
        nextPayload: {
          schemaVersion: 1,
          hold: {
            kind: 'cleared',
            clearedSource: 'this_visit_hold',
            clearedPriorHoldVisitSlug: 'forged-visit-slug',
          },
          review: null,
        },
      }),
    )
    expect(both.kind).toBe('ok')
    if (both.kind !== 'ok') return
    expect(both.referralTransition).toEqual(['cleared_medical_clearance', 'cleared_prior_hold'])
    expect(both.clearedPriorHoldVisitSlug).toBe('real-prior-visit-slug')
    const bothStored = intakeReviewStoredSectionSchema.parse(both.payloadToStore)
    expect(bothStored.hold).toMatchObject({
      kind: 'cleared',
      clearedSource: 'both',
      clearedPriorHoldVisitSlug: 'real-prior-visit-slug',
    })
  })

  it('T5, T6 & X4: clears carried-forward prior hold, rejects when no hold active or already cleared on results', async () => {
    // T5: carried hold active -> ok
    const t5 = await validateIntakeReviewTransition(
      makeCtx({
        nowIso: NOW_1,
        getActivePriorHoldVisitSlug: async () => 'prior-visit-slug',
        nextPayload: {
          schemaVersion: 1,
          hold: { kind: 'cleared', clearedPriorHoldVisitSlug: 'forged-slug' },
          review: null,
        },
      }),
    )
    expect(t5.kind).toBe('ok')
    if (t5.kind === 'ok') {
      expect(t5.referralTransition).toBe('cleared_prior_hold')
      expect(t5.clearedPriorHoldVisitSlug).toBe('prior-visit-slug')
      const stored = intakeReviewStoredSectionSchema.parse(t5.payloadToStore)
      expect(stored.hold).toMatchObject({
        kind: 'cleared',
        clearedSource: 'prior_visit_hold',
        clearedPriorHoldVisitSlug: 'prior-visit-slug',
      })
    }

    // T6: no hold active -> rejected
    const t6 = await validateIntakeReviewTransition(
      makeCtx({
        nowIso: NOW_1,
        getActivePriorHoldVisitSlug: async () => null,
        nextPayload: { schemaVersion: 1, hold: { kind: 'cleared' }, review: null },
      }),
    )
    expect(t6).toMatchObject({ kind: 'rejected', status: 400, code: 'NO_ACTIVE_HOLD_TO_CLEAR' })

    // X4: carried hold already cleared on resultsOutcome -> rejected with NO_ACTIVE_HOLD_TO_CLEAR
    const x4 = await validateIntakeReviewTransition(
      makeCtx({
        nowIso: NOW_1,
        getActivePriorHoldVisitSlug: async () => 'prior-visit-slug',
        otherSectionsRaw: {
          resultsOutcome: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: null,
            medicalClearanceReceived: true,
            referralRemovedReason: null,
          },
        },
        nextPayload: { schemaVersion: 1, hold: { kind: 'cleared' }, review: null },
      }),
    )
    expect(x4).toMatchObject({ kind: 'rejected', status: 400, code: 'NO_ACTIVE_HOLD_TO_CLEAR' })
  })

  it('T7: rejects removing an active hold without a reason (hold.kind = none)', async () => {
    const decision = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: makeHeldStored(),
        nowIso: NOW_2,
        nextPayload: { schemaVersion: 1, hold: { kind: 'none' }, review: null },
      }),
    )
    expect(decision).toMatchObject({
      kind: 'rejected',
      status: 400,
      code: 'REFERRAL_REMOVAL_REASON_REQUIRED',
    })
  })

  it('T8: records a new hold after cleared or removed_in_error with a fresh recordedAt and kept history', async () => {
    const prevCleared: IntakeReviewStoredSection = {
      schemaVersion: 1,
      hold: {
        kind: 'cleared',
        clearedSource: 'this_visit_hold',
        clearedPriorHoldVisitSlug: null,
        clearedAt: NOW_2,
        clearedByUserId: 10,
        clearedActingAsUserId: null,
      },
      review: null,
      history: [
        {
          eventType: 'cleared_medical_clearance',
          occurredAt: NOW_2,
          actorUserId: 10,
          actingAsUserId: null,
        },
        {
          eventType: 'hold_recorded',
          occurredAt: NOW_1,
          actorUserId: 10,
          actingAsUserId: null,
        },
      ],
    }

    const decision = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: prevCleared,
        nowIso: NOW_3,
        nextPayload: {
          schemaVersion: 1,
          hold: { kind: 'held', reasonCode: 'dizziness_or_one_sided_tinnitus', note: '' },
          review: null,
        },
      }),
    )
    expect(decision.kind).toBe('ok')
    if (decision.kind !== 'ok') return
    expect(decision.referralTransition).toBe('hold_recorded')
    const stored = intakeReviewStoredSectionSchema.parse(decision.payloadToStore)
    expect(stored.hold.kind === 'held' && stored.hold.recordedAt).toBe(NOW_3)
    expect(stored.history.map((e) => e.eventType)).toEqual([
      'hold_recorded',
      'cleared_medical_clearance',
      'hold_recorded',
    ])
  })

  it('T9 & P-4: marks intake reviewed, validates snapshot ownership, preserves review unless markReviewed, and preserves omitted history', async () => {
    // Rejects cross-patient / invalid snapshot
    const badSnap = await validateIntakeReviewTransition(
      makeCtx({
        verifyPatientIntakeSnapshot: async () => false,
        nextPayload: {
          schemaVersion: 1,
          hold: { kind: 'none' },
          markReviewed: true,
          review: { snapshotSlug: 'other-patient-snap', snapshotVersion: 1 },
        },
      }),
    )
    expect(badSnap).toMatchObject({
      kind: 'rejected',
      status: 400,
      code: 'INVALID_INTAKE_SNAPSHOT',
    })

    // Valid markReviewed with snapshot
    const first = await validateIntakeReviewTransition(
      makeCtx({
        nowIso: NOW_1,
        nextPayload: {
          schemaVersion: 1,
          hold: { kind: 'none' },
          markReviewed: true,
          review: {
            snapshotSlug: 'snap-1',
            snapshotVersion: 1,
            reviewedAt: '1990-01-01T00:00:00.000Z',
            reviewedByUserId: 999,
          },
        },
      }),
    )
    expect(first.kind).toBe('ok')
    if (first.kind !== 'ok') return
    expect(first.referralTransition).toBe('intake_reviewed')
    const firstStored = intakeReviewStoredSectionSchema.parse(first.payloadToStore)
    expect(firstStored.review).toEqual({
      snapshotSlug: 'snap-1',
      snapshotVersion: 1,
      reviewedAt: NOW_1,
      reviewedByUserId: 10,
      reviewedActingAsUserId: null,
    })

    // P-4: subsequent hold save omitting history AND without markReviewed keeps BOTH stored history AND review stamp!
    const second = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: firstStored,
        nowIso: NOW_2,
        nextPayload: {
          schemaVersion: 1,
          hold: { kind: 'held', reasonCode: 'wax_needs_medical_removal', note: '' },
          review: null, // client did not set markReviewed; stored review MUST survive!
        },
      }),
    )
    expect(second.kind).toBe('ok')
    if (second.kind !== 'ok') return
    const secondStored = intakeReviewStoredSectionSchema.parse(second.payloadToStore)
    expect(secondStored.review).toEqual(firstStored.review)
    expect(secondStored.history.map((e) => e.eventType)).toEqual([
      'hold_recorded',
      'intake_reviewed',
    ])
  })

  it('T10: rejects any write to an unreadable stored intakeReview section with SECTION_UNREADABLE', async () => {
    const decision = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: { schemaVersion: 1, corrupt: true },
        nextPayload: { schemaVersion: 1, hold: { kind: 'none' }, markReviewed: true, review: null },
      }),
    )
    expect(decision).toMatchObject({ kind: 'rejected', status: 400, code: 'SECTION_UNREADABLE' })
  })

  it('rejects unlisted state/action pairs with INVALID_HOLD_TRANSITION (Bob #5 / Flo A)', async () => {
    const noneToRemoved = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: null,
        nextPayload: { schemaVersion: 1, hold: { kind: 'removed_in_error' }, review: null },
      }),
    )
    expect(noneToRemoved).toMatchObject({
      kind: 'rejected',
      status: 400,
      code: 'INVALID_HOLD_TRANSITION',
    })

    const clearedToRemoved = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: {
          schemaVersion: 1,
          hold: {
            kind: 'cleared',
            clearedSource: 'this_visit_hold',
            clearedPriorHoldVisitSlug: null,
            clearedAt: NOW_1,
            clearedByUserId: 10,
            clearedActingAsUserId: null,
          },
          review: null,
          history: [],
        },
        nextPayload: { schemaVersion: 1, hold: { kind: 'removed_in_error' }, review: null },
      }),
    )
    expect(clearedToRemoved).toMatchObject({
      kind: 'rejected',
      status: 400,
      code: 'INVALID_HOLD_TRANSITION',
    })
  })

  it('AC 15: rejects dropped or edited earlier history events and caps history at 20 on the 21st event', async () => {
    const prev = makeHeldStored()
    const dropped = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: prev,
        nowIso: NOW_2,
        nextPayload: {
          schemaVersion: 1,
          hold: { kind: 'held', reasonCode: 'wax_needs_medical_removal', note: '' },
          review: null,
          history: [],
        },
      }),
    )
    expect(dropped).toMatchObject({
      kind: 'rejected',
      status: 400,
      code: 'HISTORY_APPEND_ONLY_VIOLATION',
    })

    const edited = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: prev,
        nowIso: NOW_2,
        nextPayload: {
          schemaVersion: 1,
          hold: { kind: 'held', reasonCode: 'wax_needs_medical_removal', note: '' },
          review: null,
          history: [{ eventType: 'hold_edited', occurredAt: NOW_1 }],
        },
      }),
    )
    expect(edited).toMatchObject({
      kind: 'rejected',
      status: 400,
      code: 'HISTORY_APPEND_ONLY_VIOLATION',
    })

    // 20 -> 21st event drops oldest
    const full20History = Array.from({ length: INTAKE_REVIEW_HISTORY_MAX_EVENTS }, (_, idx) => ({
      eventType: 'hold_edited' as const,
      occurredAt: `2026-12-10T08:${String(59 - idx).padStart(2, '0')}:00.000Z`,
      actorUserId: 10,
      actingAsUserId: null,
    }))
    const prev20 = makeHeldStored({ history: full20History })
    const event21 = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: prev20,
        nowIso: NOW_3,
        nextPayload: {
          schemaVersion: 1,
          hold: { kind: 'held', reasonCode: 'asymmetric_or_one_sided_hearing_loss', note: '21st' },
          review: null,
        },
      }),
    )
    expect(event21.kind).toBe('ok')
    if (event21.kind !== 'ok') return
    const stored21 = intakeReviewStoredSectionSchema.parse(event21.payloadToStore)
    expect(stored21.history).toHaveLength(INTAKE_REVIEW_HISTORY_MAX_EVENTS)
    expect(stored21.history[0]?.occurredAt).toBe(NOW_3)
    expect(stored21.history[19]?.occurredAt).toBe(full20History[18]?.occurredAt)
  })

  it('BH222P-1 & OQ-1: stamps both real and acted-as IDs on impersonated hold/review, refuses impersonated clearance and PCC under provider-only', async () => {
    const impHold = await validateIntakeReviewTransition(
      makeCtx({
        actor: IMPERSONATED_PROVIDER,
        nowIso: NOW_1,
        nextPayload: {
          schemaVersion: 1,
          hold: { kind: 'held', reasonCode: 'wax_needs_medical_removal', note: '' },
          markReviewed: true,
          review: null,
        },
      }),
    )
    expect(impHold.kind).toBe('ok')
    if (impHold.kind === 'ok') {
      expect(impHold.referralTransition).toEqual(['hold_recorded', 'intake_reviewed'])
      const stored = intakeReviewStoredSectionSchema.parse(impHold.payloadToStore)
      expect(stored.hold.kind === 'held' && stored.hold.recordedByUserId).toBe(10)
      expect(stored.hold.kind === 'held' && stored.hold.recordedActingAsUserId).toBe(42)
      expect(stored.review?.reviewedByUserId).toBe(10)
      expect(stored.review?.reviewedActingAsUserId).toBe(42)
      expect(stored.history[0]?.actingAsUserId).toBe(42)
    }

    const impClear = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: makeHeldStored(),
        actor: IMPERSONATED_PROVIDER,
        nowIso: NOW_2,
        nextPayload: { schemaVersion: 1, hold: { kind: 'cleared' }, review: null },
      }),
    )
    expect(impClear).toMatchObject({
      kind: 'rejected',
      status: 403,
      code: 'REFERRAL_CLEARANCE_FORBIDDEN',
    })

    const pccClearProviderOnly = await validateIntakeReviewTransition(
      makeCtx({
        previousRaw: makeHeldStored(),
        actor: PCC,
        clearancePolicyMode: 'practice_provider_only',
        nowIso: NOW_2,
        nextPayload: { schemaVersion: 1, hold: { kind: 'cleared' }, review: null },
      }),
    )
    expect(pccClearProviderOnly).toMatchObject({
      kind: 'rejected',
      status: 403,
      code: 'REFERRAL_CLEARANCE_FORBIDDEN',
    })

    const pccHoldProviderOnly = await validateIntakeReviewTransition(
      makeCtx({
        actor: PCC,
        clearancePolicyMode: 'practice_provider_only',
        nowIso: NOW_1,
        nextPayload: {
          schemaVersion: 1,
          hold: { kind: 'held', reasonCode: 'wax_needs_medical_removal', note: '' },
          review: null,
        },
      }),
    )
    expect(pccHoldProviderOnly.kind).toBe('ok')
  })
})
