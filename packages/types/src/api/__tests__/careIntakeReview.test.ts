import { describe, expect, it } from 'vitest'
import {
  CARE_VISIT_WORKSPACE_MAX_PAYLOAD_BYTES,
  CARE_VISIT_WORKSPACE_SECTION_KEYS,
  type CareVisitWorkspaceSectionEnvelope,
  type CareVisitWorkspaceSectionKey,
} from '../careVisitWorkspace.js'
import {
  deriveActivePriorReferralHold,
  deriveWorkspaceStepStatuses,
  hasUnreadableReferralHoldSection,
  resolveActiveReferralHoldState,
  type CareVisitWorkspaceStatusExtractorMap,
} from '../careVisitWorkspaceStatus.js'
import {
  extractIntakeReviewStatus,
  INTAKE_REVIEW_HISTORY_MAX_EVENTS,
  intakeReviewPatchSectionSchema,
  intakeReviewStoredSectionSchema,
  intakeReviewWireSectionSchema,
  REFERRAL_TRANSITION_AUDIT_VALUES,
  type IntakeReviewStoredSection,
  type IntakeReviewWireSection,
} from '../careIntakeReview.js'
import { extractResultsOutcomeStatus, resultsOutcomeSectionSchema } from '../careResultsOutcome.js'

function makeSections(
  overrides: Partial<Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope>> = {},
): Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope> {
  const out = {} as Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope>
  for (const key of CARE_VISIT_WORKSPACE_SECTION_KEYS) {
    out[key] = overrides[key] ?? { data: null, version: 0 }
  }
  return out
}

const TEST_EXTRACTORS: CareVisitWorkspaceStatusExtractorMap = {
  intakeReview: extractIntakeReviewStatus,
  resultsOutcome: extractResultsOutcomeStatus,
}

const SAMPLE_STORED_REVIEW = {
  snapshotSlug: 'snap-example-1',
  snapshotVersion: 2,
  reviewedAt: '2026-12-10T10:00:00.000Z',
  reviewedByUserId: 12,
  reviewedActingAsUserId: null,
} as const

const SAMPLE_WIRE_REVIEW = {
  snapshotSlug: 'snap-example-1',
  snapshotVersion: 2,
  reviewedAt: '2026-12-10T10:00:00.000Z',
  reviewedByDisplayName: 'Pat Example',
  reviewedActingAsDisplayName: null,
} as const

describe('QVR-222 careIntakeReview schemas, extractor, state table & spine integration', () => {
  it('exposes the closed 6-value REFERRAL_TRANSITION_AUDIT_VALUES list', () => {
    expect(REFERRAL_TRANSITION_AUDIT_VALUES).toEqual([
      'hold_recorded',
      'hold_edited',
      'removed_entered_in_error',
      'cleared_medical_clearance',
      'cleared_prior_hold',
      'intake_reviewed',
    ])
    expect(INTAKE_REVIEW_HISTORY_MAX_EVENTS).toBe(20)
  })

  it('rejects any demographic difference field or unknown key on strict PATCH schema (AC 11)', () => {
    const withDiffKey = intakeReviewPatchSectionSchema.safeParse({
      schemaVersion: 1,
      hold: { kind: 'none' },
      review: null,
      discrepancies: [{ conceptKey: 'full_name', choice: 'keep_suno' }],
    })
    expect(withDiffKey.success).toBe(false)

    const withChoiceKey = intakeReviewPatchSectionSchema.safeParse({
      schemaVersion: 1,
      hold: { kind: 'none' },
      review: null,
      demographicChoices: { email: 'intake' },
    })
    expect(withChoiceKey.success).toBe(false)
  })

  it('enforces shared note rules: trimmed plain text <= 1000 chars and Other requires note (AC 6)', () => {
    const otherNoNote = intakeReviewPatchSectionSchema.safeParse({
      schemaVersion: 1,
      hold: { kind: 'held', reasonCode: 'other_medical_concern', note: '   ' },
      review: null,
    })
    expect(otherNoNote.success).toBe(false)

    const tooLong = intakeReviewPatchSectionSchema.safeParse({
      schemaVersion: 1,
      hold: {
        kind: 'held',
        reasonCode: 'asymmetric_or_one_sided_hearing_loss',
        note: 'a'.repeat(1001),
      },
      review: null,
    })
    expect(tooLong.success).toBe(false)

    const validMax = intakeReviewPatchSectionSchema.safeParse({
      schemaVersion: 1,
      hold: {
        kind: 'held',
        reasonCode: 'other_medical_concern',
        note: `  ${'a'.repeat(1000)}  `,
      },
      review: null,
    })
    expect(validMax.success).toBe(true)
    if (validMax.success && validMax.data.hold.kind === 'held') {
      expect(validMax.data.hold.note).toHaveLength(1000)
    }
  })

  it('separates stored schema (numeric user IDs) from wire schema (display names, zero IDs) (P-5)', () => {
    const stored: IntakeReviewStoredSection = {
      schemaVersion: 1,
      hold: {
        kind: 'held',
        reasonCode: 'ear_pain_drainage_or_infection',
        note: 'Redness noted on intake.',
        recordedAt: '2026-12-10T09:00:00.000Z',
        recordedByUserId: 7,
        recordedActingAsUserId: 42,
        updatedAt: '2026-12-10T09:00:00.000Z',
        updatedByUserId: 7,
        updatedActingAsUserId: 42,
      },
      review: SAMPLE_STORED_REVIEW,
      history: [
        {
          eventType: 'hold_recorded',
          occurredAt: '2026-12-10T09:00:00.000Z',
          actorUserId: 7,
          actingAsUserId: 42,
        },
      ],
    }
    expect(intakeReviewStoredSectionSchema.safeParse(stored).success).toBe(true)
    expect(intakeReviewWireSectionSchema.safeParse(stored).success).toBe(false)

    const wire: IntakeReviewWireSection = {
      schemaVersion: 1,
      hold: {
        kind: 'held',
        reasonCode: 'ear_pain_drainage_or_infection',
        note: 'Redness noted on intake.',
        recordedAt: '2026-12-10T09:00:00.000Z',
        recordedByDisplayName: 'Operator Example',
        recordedActingAsDisplayName: 'Sam Sample',
        updatedAt: '2026-12-10T09:00:00.000Z',
        updatedByDisplayName: 'Operator Example',
        updatedActingAsDisplayName: 'Sam Sample',
      },
      review: SAMPLE_WIRE_REVIEW,
      history: [
        {
          eventType: 'hold_recorded',
          occurredAt: '2026-12-10T09:00:00.000Z',
          actorDisplayName: 'Operator Example',
          actingAsDisplayName: 'Sam Sample',
        },
      ],
    }
    expect(intakeReviewWireSectionSchema.safeParse(wire).success).toBe(true)
    expect(intakeReviewStoredSectionSchema.safeParse(wire).success).toBe(false)
  })

  it('stays well under 64 KiB at the 20-event cap with a 1000-character hold note (AC 15)', () => {
    const maxPayload: IntakeReviewStoredSection = {
      schemaVersion: 1,
      hold: {
        kind: 'held',
        reasonCode: 'other_medical_concern',
        note: 'x'.repeat(1000),
        recordedAt: '2026-12-10T09:00:00.000Z',
        recordedByUserId: 999999,
        recordedActingAsUserId: 888888,
        updatedAt: '2026-12-10T09:05:00.000Z',
        updatedByUserId: 999999,
        updatedActingAsUserId: 888888,
      },
      review: SAMPLE_STORED_REVIEW,
      history: Array.from({ length: INTAKE_REVIEW_HISTORY_MAX_EVENTS }, (_, idx) => ({
        eventType: 'hold_edited' as const,
        occurredAt: `2026-12-10T09:${String(idx).padStart(2, '0')}:00.000Z`,
        actorUserId: 999999,
        actingAsUserId: 888888,
      })),
    }
    expect(intakeReviewStoredSectionSchema.safeParse(maxPayload).success).toBe(true)
    const bytes = Buffer.byteLength(JSON.stringify(maxPayload), 'utf8')
    expect(bytes).toBeLessThan(CARE_VISIT_WORKSPACE_MAX_PAYLOAD_BYTES)
  })

  it('maps every (hold.kind x review stamp) cell to the exact step status and hold flags (Bob #1)', () => {
    const heldPayload: IntakeReviewStoredSection = {
      schemaVersion: 1,
      hold: {
        kind: 'held',
        reasonCode: 'sudden_or_rapidly_worsening_hearing',
        note: '',
        recordedAt: '2026-12-10T09:00:00.000Z',
        recordedByUserId: 1,
        recordedActingAsUserId: null,
        updatedAt: '2026-12-10T09:00:00.000Z',
        updatedByUserId: 1,
        updatedActingAsUserId: null,
      },
      review: null,
      history: [],
    }
    const clearedPayload: IntakeReviewStoredSection = {
      schemaVersion: 1,
      hold: {
        kind: 'cleared',
        clearedSource: 'this_visit_hold',
        clearedPriorHoldVisitSlug: null,
        clearedAt: '2026-12-10T10:00:00.000Z',
        clearedByUserId: 1,
        clearedActingAsUserId: null,
      },
      review: null,
      history: [],
    }
    const removedPayload: IntakeReviewStoredSection = {
      schemaVersion: 1,
      hold: {
        kind: 'removed_in_error',
        removedAt: '2026-12-10T10:00:00.000Z',
        removedByUserId: 1,
        removedActingAsUserId: null,
      },
      review: null,
      history: [],
    }
    const nonePayload: IntakeReviewStoredSection = {
      schemaVersion: 1,
      hold: { kind: 'none' },
      review: null,
      history: [],
    }

    const cases: Array<{
      name: string
      payload: IntakeReviewStoredSection | null
      expectedStatus: 'not_started' | 'done'
      holdActive: boolean
      holdCleared: boolean
      cascades: boolean
    }> = [
      {
        name: 'null section',
        payload: null,
        expectedStatus: 'not_started',
        holdActive: false,
        holdCleared: false,
        cascades: false,
      },
      {
        name: 'none + no review',
        payload: nonePayload,
        expectedStatus: 'not_started',
        holdActive: false,
        holdCleared: false,
        cascades: false,
      },
      {
        name: 'none + reviewed',
        payload: { ...nonePayload, review: SAMPLE_STORED_REVIEW },
        expectedStatus: 'done',
        holdActive: false,
        holdCleared: false,
        cascades: false,
      },
      {
        name: 'held + no review',
        payload: heldPayload,
        expectedStatus: 'done',
        holdActive: true,
        holdCleared: false,
        cascades: true,
      },
      {
        name: 'held + reviewed',
        payload: { ...heldPayload, review: SAMPLE_STORED_REVIEW },
        expectedStatus: 'done',
        holdActive: true,
        holdCleared: false,
        cascades: true,
      },
      {
        name: 'cleared + no review',
        payload: clearedPayload,
        expectedStatus: 'not_started',
        holdActive: false,
        holdCleared: true,
        cascades: false,
      },
      {
        name: 'cleared + reviewed',
        payload: { ...clearedPayload, review: SAMPLE_STORED_REVIEW },
        expectedStatus: 'done',
        holdActive: false,
        holdCleared: true,
        cascades: false,
      },
      {
        name: 'removed_in_error + no review',
        payload: removedPayload,
        expectedStatus: 'not_started',
        holdActive: false,
        holdCleared: false,
        cascades: false,
      },
      {
        name: 'removed_in_error + reviewed',
        payload: { ...removedPayload, review: SAMPLE_STORED_REVIEW },
        expectedStatus: 'done',
        holdActive: false,
        holdCleared: false,
        cascades: false,
      },
    ]

    for (const tc of cases) {
      const extracted = extractIntakeReviewStatus(tc.payload)
      expect(extracted.referralHoldActive ?? false, tc.name).toBe(tc.holdActive)
      expect(extracted.referralHoldCleared ?? false, tc.name).toBe(tc.holdCleared)
      expect(extracted.notNeededDownstream != null, tc.name).toBe(tc.cascades)
      const statuses = deriveWorkspaceStepStatuses(
        makeSections({ intakeReview: { data: tc.payload, version: tc.payload ? 1 : 0 } }),
        TEST_EXTRACTORS,
      )
      expect(statuses.intake.status, tc.name).toBe(tc.expectedStatus)
    }
  })

  it('AC 25: relabels a finished results step under an intake hold and restores it to done when cleared', () => {
    const resultsDone = {
      schemaVersion: 1,
      outcome: 'proceedsToRecommendation',
      reasonCode: null,
      summaryNote: null,
      medicalClearanceReceived: false,
      referralRemovedReason: null,
    }
    const intakeHeld: IntakeReviewWireSection = {
      schemaVersion: 1,
      hold: {
        kind: 'held',
        reasonCode: 'asymmetric_or_one_sided_hearing_loss',
        note: '',
        recordedAt: '2026-12-10T09:00:00.000Z',
        recordedByDisplayName: 'Sam Sample',
        recordedActingAsDisplayName: null,
        updatedAt: '2026-12-10T09:00:00.000Z',
        updatedByDisplayName: 'Sam Sample',
        updatedActingAsDisplayName: null,
      },
      review: null,
      history: [],
    }
    const underHold = deriveWorkspaceStepStatuses(
      makeSections({
        intakeReview: { data: intakeHeld, version: 1 },
        resultsOutcome: { data: resultsDone, version: 1 },
      }),
      TEST_EXTRACTORS,
    )
    expect(underHold.intake).toEqual({ status: 'done' })
    expect(underHold.results).toEqual({ status: 'not_needed', reason: 'medical_referral_hold' })
    expect(underHold['ear-check']).toEqual({
      status: 'not_needed',
      reason: 'medical_referral_hold',
    })
    expect(underHold['fit-rem']).toEqual({ status: 'not_needed', reason: 'medical_referral_hold' })

    const intakeCleared: IntakeReviewWireSection = {
      schemaVersion: 1,
      hold: {
        kind: 'cleared',
        clearedSource: 'this_visit_hold',
        clearedPriorHoldVisitSlug: null,
        clearedAt: '2026-12-10T10:00:00.000Z',
        clearedByDisplayName: 'Sam Sample',
        clearedActingAsDisplayName: null,
      },
      review: SAMPLE_WIRE_REVIEW,
      history: [],
    }
    const afterClear = deriveWorkspaceStepStatuses(
      makeSections({
        intakeReview: { data: intakeCleared, version: 2 },
        resultsOutcome: { data: resultsDone, version: 1 },
      }),
      TEST_EXTRACTORS,
    )
    expect(afterClear.results).toEqual({ status: 'done' })
  })

  it('X1, X3, X4 & P-5 prior-visit walk: resolves cross-step and carried-hold rankings accurately', () => {
    const resultsReferral = {
      schemaVersion: 1,
      outcome: 'medicalReferral',
      reasonCode: 'conductive_finding_air_bone_gap',
      summaryNote: null,
      medicalClearanceReceived: false,
      referralRemovedReason: null,
    }
    const intakeCleared: IntakeReviewStoredSection = {
      schemaVersion: 1,
      hold: {
        kind: 'cleared',
        clearedSource: 'this_visit_hold',
        clearedPriorHoldVisitSlug: null,
        clearedAt: '2026-12-10T10:00:00.000Z',
        clearedByUserId: 1,
        clearedActingAsUserId: null,
      },
      review: null,
      history: [],
    }
    // X1: clearing intake hold leaves badge up for active results referral.
    const x1 = resolveActiveReferralHoldState(
      makeSections({
        intakeReview: { data: intakeCleared, version: 2 },
        resultsOutcome: { data: resultsReferral, version: 1 },
      }),
      '2026-12-10',
      null,
      TEST_EXTRACTORS,
    )
    expect(x1).toEqual({
      active: true,
      origin: 'current_visit',
      visitSlug: null,
      visitDate: '2026-12-10',
      source: 'results_referral',
    })

    // P-5 prior-visit walk parses stored intakeReview with numeric actorUserId cleanly.
    const storedHold: IntakeReviewStoredSection = {
      schemaVersion: 1,
      hold: {
        kind: 'held',
        reasonCode: 'dizziness_or_one_sided_tinnitus',
        note: '',
        recordedAt: '2026-12-01T09:00:00.000Z',
        recordedByUserId: 5,
        recordedActingAsUserId: null,
        updatedAt: '2026-12-01T09:00:00.000Z',
        updatedByUserId: 5,
        updatedActingAsUserId: null,
      },
      review: null,
      history: [
        {
          eventType: 'hold_recorded',
          occurredAt: '2026-12-01T09:00:00.000Z',
          actorUserId: 5,
          actingAsUserId: null,
        },
      ],
    }
    const walk = deriveActivePriorReferralHold(
      [
        {
          visitSlug: 'visit-prior-1',
          visitDate: '2026-12-01',
          intakeReview: storedHold,
          resultsOutcome: null,
        },
      ],
      {
        intakeReview: intakeReviewStoredSectionSchema,
        resultsOutcome: resultsOutcomeSectionSchema,
      },
      TEST_EXTRACTORS,
    )
    expect(walk.priorReferralHoldUnknown).toBe(false)
    expect(walk.activePriorReferralHold).toEqual({
      visitSlug: 'visit-prior-1',
      visitDate: '2026-12-01',
      source: 'intake_hold',
    })
  })

  it('AC 23: detects unreadable current-visit referral hold sections', () => {
    expect(hasUnreadableReferralHoldSection(makeSections())).toBe(false)
    expect(
      hasUnreadableReferralHoldSection(
        makeSections({ intakeReview: { data: null, version: 1, unreadable: true } }),
      ),
    ).toBe(true)
    expect(
      hasUnreadableReferralHoldSection(
        makeSections({ resultsOutcome: { data: null, version: 1, unreadable: true } }),
      ),
    ).toBe(true)
  })
})
