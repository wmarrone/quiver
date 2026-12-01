import { describe, expect, it } from 'vitest'
import {
  CARE_VISIT_WORKSPACE_SECTION_KEYS,
  CARE_VISIT_WORKSPACE_SECTION_SCHEMAS,
  careVisitWorkspaceResponseSchema,
  type CareVisitWorkspaceSectionEnvelope,
  type CareVisitWorkspaceSectionKey,
} from '../careVisitWorkspace.js'
import {
  CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS,
  deriveActivePriorReferralHold,
  deriveWorkspaceStepStatuses,
  resolveActiveReferralHoldState,
} from '../careVisitWorkspaceStatus.js'
import {
  DECLINED_REASON_OPTIONS,
  DEFERRED_REASON_OPTIONS,
  MEDICAL_REFERRAL_REASON_OPTIONS,
  NO_AIDS_RECOMMENDED_REASON_OPTIONS,
  extractResultsOutcomeStatus,
  resultsOutcomeSectionSchema,
} from '../careResultsOutcome.js'

function makeSections(
  overrides: Partial<Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope>> = {},
): Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope> {
  const out = {} as Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope>
  for (const key of CARE_VISIT_WORKSPACE_SECTION_KEYS) {
    out[key] = overrides[key] ?? { data: null, version: 0 }
  }
  return out
}

describe('QVR-224-AC6a..c: resultsOutcome schema, reason catalogs, and workspace status integration', () => {
  it('registers resultsOutcome schema and status extractor in QVR-268 registries', () => {
    expect(CARE_VISIT_WORKSPACE_SECTION_SCHEMAS.resultsOutcome).toBe(resultsOutcomeSectionSchema)
    expect(CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS.resultsOutcome).toBe(extractResultsOutcomeStatus)
  })

  it('exposes Flo exact closed per-outcome reason labels verbatim (FLO224P-1)', () => {
    expect(MEDICAL_REFERRAL_REASON_OPTIONS.map((o) => o.label)).toEqual([
      'Asymmetric or one-sided hearing loss',
      'Sudden or rapidly worsening hearing',
      'Ear pain, drainage or infection',
      'Conductive finding (air-bone gap)',
      'Wax that needs medical removal',
      'Dizziness or one-sided tinnitus',
      'Other medical concern',
    ])
    expect(NO_AIDS_RECOMMENDED_REASON_OPTIONS.map((o) => o.label)).toEqual([
      'Hearing within normal limits',
      'Too mild to benefit from hearing aids now',
      'Not suited to hearing aids (refer for other options)',
      'Other',
    ])
    expect(DEFERRED_REASON_OPTIONS.map((o) => o.label)).toEqual([
      'Wants time to think it over',
      'Wants to include family',
      'Cost or coverage questions',
      'Timing, will schedule later',
      'Other',
    ])
    expect(DECLINED_REASON_OPTIONS.map((o) => o.label)).toEqual([
      'Cost',
      "Doesn't feel ready or see a need",
      'Prefers another provider',
      'Other',
    ])
  })

  it('validates closed reason lists, requires note for Other/Other medical concern, caps note at 1000 chars, and rejects cross-field violations (AC6a, AC6b)', () => {
    // Valid proceedsToRecommendation
    expect(
      resultsOutcomeSectionSchema.safeParse({
        schemaVersion: 1,
        outcome: 'proceedsToRecommendation',
        reasonCode: null,
        summaryNote: null,
        medicalClearanceReceived: false,
        referralRemovedReason: null,
      }).success,
    ).toBe(true)

    // Cross-outcome mismatched reason rejected
    expect(
      resultsOutcomeSectionSchema.safeParse({
        schemaVersion: 1,
        outcome: 'declined',
        reasonCode: 'wax_needs_medical_removal',
        summaryNote: null,
        medicalClearanceReceived: false,
        referralRemovedReason: null,
      }).success,
    ).toBe(false)

    // proceedsToRecommendation with non-null reason rejected
    expect(
      resultsOutcomeSectionSchema.safeParse({
        schemaVersion: 1,
        outcome: 'proceedsToRecommendation',
        reasonCode: 'other',
        summaryNote: 'some note',
        medicalClearanceReceived: false,
        referralRemovedReason: null,
      }).success,
    ).toBe(false)

    // Unknown field rejected
    expect(
      resultsOutcomeSectionSchema.safeParse({
        schemaVersion: 1,
        outcome: 'proceedsToRecommendation',
        reasonCode: null,
        summaryNote: null,
        medicalClearanceReceived: false,
        referralRemovedReason: null,
        extra: true,
      }).success,
    ).toBe(false)

    // Other & Other medical concern require non-empty trimmed summaryNote
    for (const bad of [
      { outcome: 'medicalReferral', reasonCode: 'other_medical_concern', summaryNote: null },
      { outcome: 'medicalReferral', reasonCode: 'other_medical_concern', summaryNote: '   ' },
      { outcome: 'noAidsRecommended', reasonCode: 'other', summaryNote: '' },
      { outcome: 'deferred', reasonCode: 'other', summaryNote: null },
      { outcome: 'declined', reasonCode: 'other', summaryNote: '  ' },
    ]) {
      expect(
        resultsOutcomeSectionSchema.safeParse({
          schemaVersion: 1,
          ...bad,
          medicalClearanceReceived: false,
          referralRemovedReason: null,
        }).success,
      ).toBe(false)
    }

    // Other with non-empty note accepted; >1000 chars rejected
    expect(
      resultsOutcomeSectionSchema.safeParse({
        schemaVersion: 1,
        outcome: 'medicalReferral',
        reasonCode: 'other_medical_concern',
        summaryNote: '  Referred to ENT  ',
        medicalClearanceReceived: false,
        referralRemovedReason: null,
      }).success,
    ).toBe(true)
    expect(
      resultsOutcomeSectionSchema.safeParse({
        schemaVersion: 1,
        outcome: 'deferred',
        reasonCode: 'wants_time_to_think',
        summaryNote: 'x'.repeat(1001),
        medicalClearanceReceived: false,
        referralRemovedReason: null,
      }).success,
    ).toBe(false)

    // Cross-field rejections (AC6b step 4)
    expect(
      resultsOutcomeSectionSchema.safeParse({
        schemaVersion: 1,
        outcome: 'medicalReferral',
        reasonCode: 'asymmetric_or_one_sided_hearing_loss',
        summaryNote: null,
        medicalClearanceReceived: true,
        referralRemovedReason: null,
      }).success,
    ).toBe(false)
    expect(
      resultsOutcomeSectionSchema.safeParse({
        schemaVersion: 1,
        outcome: 'medicalReferral',
        reasonCode: 'asymmetric_or_one_sided_hearing_loss',
        summaryNote: null,
        medicalClearanceReceived: false,
        referralRemovedReason: 'entered_in_error',
      }).success,
    ).toBe(false)
    expect(
      resultsOutcomeSectionSchema.safeParse({
        schemaVersion: 1,
        outcome: 'proceedsToRecommendation',
        reasonCode: null,
        summaryNote: null,
        medicalClearanceReceived: true,
        referralRemovedReason: 'entered_in_error',
      }).success,
    ).toBe(false)
  })

  it('derives downstream not_needed cascades and lossless reversal via real QVR-268 registries (AC6a)', () => {
    expect(extractResultsOutcomeStatus({ bad: true })).toEqual({ complete: false })

    const outcomeReasons: Array<[string, string, string]> = [
      ['medicalReferral', 'asymmetric_or_one_sided_hearing_loss', 'medical_referral'],
      ['noAidsRecommended', 'hearing_within_normal_limits', 'no_aids_recommended'],
      ['deferred', 'wants_time_to_think', 'deferred'],
      ['declined', 'cost', 'declined'],
    ]

    for (const [outcome, reasonCode, expectedReason] of outcomeReasons) {
      const statuses = deriveWorkspaceStepStatuses(
        makeSections({
          resultsOutcome: {
            data: {
              schemaVersion: 1,
              outcome,
              reasonCode,
              summaryNote: null,
              medicalClearanceReceived: false,
              referralRemovedReason: null,
            },
            version: 1,
          },
          styleSelection: { data: { schemaVersion: 1 }, version: 1 },
        }),
      )
      expect(statuses.results).toEqual({ status: 'done' })
      expect(statuses.selection).toEqual({ status: 'not_needed', reason: expectedReason })
      expect(statuses.coverage).toEqual({ status: 'not_needed', reason: expectedReason })
      expect(statuses.goals).toEqual({ status: 'not_needed', reason: expectedReason })
      expect(statuses['fit-rem']).toEqual({ status: 'not_needed', reason: expectedReason })
    }

    // Reversal back to proceedsToRecommendation restores populated downstream step to done
    const reversed = deriveWorkspaceStepStatuses(
      makeSections({
        resultsOutcome: {
          data: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: null,
            medicalClearanceReceived: false,
            referralRemovedReason: 'entered_in_error',
          },
          version: 2,
        },
        styleSelection: { data: { schemaVersion: 1 }, version: 1 },
      }),
    )
    expect(reversed.results).toEqual({ status: 'done' })
    expect(reversed.selection).toEqual({ status: 'done' })
    expect(reversed.coverage).toEqual({ status: 'not_started' })
  })

  it('carries forward medical-referral hold across visits and clears only on explicit clearance (AC6b, AC6c)', () => {
    const visit1Referral = {
      schemaVersion: 1,
      outcome: 'medicalReferral',
      reasonCode: 'asymmetric_or_one_sided_hearing_loss',
      summaryNote: null,
      medicalClearanceReceived: false,
      referralRemovedReason: null,
    }

    // Visit 2 walk sees Visit 1 referral hold
    const walkOnVisit2 = deriveActivePriorReferralHold([
      {
        visitSlug: 'visit1'.padEnd(24, '0'),
        visitDate: '2026-11-10',
        intakeReview: null,
        resultsOutcome: visit1Referral,
      },
    ])
    expect(walkOnVisit2.activePriorReferralHold).toEqual({
      visitSlug: 'visit1'.padEnd(24, '0'),
      visitDate: '2026-11-10',
      source: 'results_referral',
    })
    expect(walkOnVisit2.priorReferralHoldUnknown).toBe(false)

    // Recording a later outcome alone (medicalClearanceReceived: false) keeps hold active
    const visit2PlainOutcome = {
      schemaVersion: 1,
      outcome: 'proceedsToRecommendation',
      reasonCode: null,
      summaryNote: null,
      medicalClearanceReceived: false,
      referralRemovedReason: null,
    }
    expect(
      resolveActiveReferralHoldState(
        makeSections({ resultsOutcome: { data: visit2PlainOutcome, version: 1 } }),
        '2026-11-20',
        walkOnVisit2.activePriorReferralHold,
      ),
    ).toEqual({
      active: true,
      origin: 'prior_visit',
      visitSlug: 'visit1'.padEnd(24, '0'),
      visitDate: '2026-11-10',
      source: 'results_referral',
    })

    // Checking medicalClearanceReceived: true clears the hold on Visit 2 and for Visit 3
    const visit2Cleared = { ...visit2PlainOutcome, medicalClearanceReceived: true }
    expect(
      resolveActiveReferralHoldState(
        makeSections({ resultsOutcome: { data: visit2Cleared, version: 2 } }),
        '2026-11-20',
        walkOnVisit2.activePriorReferralHold,
      ),
    ).toEqual({ active: false })

    const walkOnVisit3AfterCheckbox = deriveActivePriorReferralHold([
      {
        visitSlug: 'visit2'.padEnd(24, '0'),
        visitDate: '2026-11-20',
        intakeReview: null,
        resultsOutcome: visit2Cleared,
      },
      {
        visitSlug: 'visit1'.padEnd(24, '0'),
        visitDate: '2026-11-10',
        intakeReview: null,
        resultsOutcome: visit1Referral,
      },
    ])
    expect(walkOnVisit3AfterCheckbox.activePriorReferralHold).toBeNull()

    // Same-visit removal: entered_in_error leaves Visit 0 earlier hold active; clearance_received clears Visit 0 too
    const enteredInError = {
      ...visit2PlainOutcome,
      referralRemovedReason: 'entered_in_error' as const,
    }
    expect(
      resolveActiveReferralHoldState(
        makeSections({ resultsOutcome: { data: enteredInError, version: 2 } }),
        '2026-11-20',
        walkOnVisit2.activePriorReferralHold,
      ),
    ).toEqual({
      active: true,
      origin: 'prior_visit',
      visitSlug: 'visit1'.padEnd(24, '0'),
      visitDate: '2026-11-10',
      source: 'results_referral',
    })

    const clearedViaRemoval = {
      ...visit2PlainOutcome,
      referralRemovedReason: 'clearance_received' as const,
    }
    expect(
      resolveActiveReferralHoldState(
        makeSections({ resultsOutcome: { data: clearedViaRemoval, version: 2 } }),
        '2026-11-20',
        walkOnVisit2.activePriorReferralHold,
      ),
    ).toEqual({ active: false })
    expect(
      deriveActivePriorReferralHold([
        {
          visitSlug: 'visit2'.padEnd(24, '0'),
          visitDate: '2026-11-20',
          intakeReview: null,
          resultsOutcome: clearedViaRemoval,
        },
        {
          visitSlug: 'visit1'.padEnd(24, '0'),
          visitDate: '2026-11-10',
          intakeReview: null,
          resultsOutcome: visit1Referral,
        },
      ]).activePriorReferralHold,
    ).toBeNull()
  })

  it('accepts additive hasLaterVisitTakenPlace on careVisitWorkspaceResponseSchema (Bob d8047d9a #1)', () => {
    const sections = makeSections()
    expect(
      careVisitWorkspaceResponseSchema.safeParse({
        workspaceSlug: null,
        patientSlug: 'p'.repeat(24),
        visitSlug: 'v'.repeat(24),
        visitDate: '2026-11-30',
        appointmentTypeKey: 'testing',
        appointmentTypeName: 'New Patient Eval',
        railMode: 'eval',
        sections,
        stepStatuses: deriveWorkspaceStepStatuses(sections),
        priorEvaluationContext: null,
        activePriorReferralHold: null,
        priorReferralHoldUnknown: false,
        hasLaterVisitTakenPlace: true,
      }).success,
    ).toBe(true)
  })
})
