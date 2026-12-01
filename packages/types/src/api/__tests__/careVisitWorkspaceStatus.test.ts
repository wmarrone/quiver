import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  CARE_PRESENTER_SCREEN_GATE_DISABLED,
  CARE_PRESENTER_TEST_SCREEN_KEYS,
  isKnownCarePresenterTestScreenKey,
} from '../carePresenter.js'
import {
  CARE_VISIT_WORKSPACE_SECTION_KEYS,
  CARE_WORKSPACE_NOT_NEEDED_REASONS,
  careVisitWorkspaceResponseSchema,
  careVisitWorkspaceVersionConflictSchema,
  patchCareVisitWorkspaceRequestSchema,
  patchCareVisitWorkspaceResponseSchema,
  railModeForAppointmentTypeKey,
  type CareVisitWorkspaceSectionEnvelope,
  type CareVisitWorkspaceSectionKey,
  type CareVisitWorkspaceStepKey,
} from '../careVisitWorkspace.js'
import {
  deriveActivePriorReferralHold,
  deriveWorkspaceStepStatuses,
  resolveActiveReferralHoldState,
  visibleStepKeysForWorkspace,
  type CareVisitWorkspaceStatusExtractorMap,
  type PriorReferralHoldCandidate,
  type PriorReferralHoldUnparseableEvent,
} from '../careVisitWorkspaceStatus.js'

function makeSections(
  overrides: Partial<Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope>> = {},
): Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope> {
  const base = {} as Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope>
  for (const key of CARE_VISIT_WORKSPACE_SECTION_KEYS) {
    base[key] = overrides[key] ?? { data: null, version: 0 }
  }
  return base
}

const intakeSchema = z
  .object({
    schemaVersion: z.literal(1),
    hold: z.boolean().optional(),
    cleared: z.boolean().optional(),
    done: z.boolean().optional(),
  })
  .strict()

const resultsSchema = z
  .object({
    schemaVersion: z.literal(1),
    outcome: z.enum([
      'proceedsToRecommendation',
      'medicalReferral',
      'noAidsRecommended',
      'deferred',
      'declined',
    ]),
  })
  .strict()

const testExtractors: CareVisitWorkspaceStatusExtractorMap = {
  intakeReview: (payload) => {
    const p = payload as z.infer<typeof intakeSchema>
    if (p.hold === true) {
      return {
        complete: true,
        referralHoldActive: true,
        notNeededDownstream: {
          steps: ['ear-check', 'results', 'selection', 'coverage', 'goals', 'fit-rem'],
          reason: 'medical_referral_hold',
        },
      }
    }
    return {
      complete: p.done !== false,
      referralHoldCleared: p.cleared === true,
      notNeededDownstream: null,
    }
  },
  resultsOutcome: (payload) => {
    const p = payload as z.infer<typeof resultsSchema>
    if (p.outcome === 'proceedsToRecommendation') {
      return { complete: true, notNeededDownstream: null }
    }
    const reasonMap = {
      medicalReferral: 'medical_referral',
      noAidsRecommended: 'no_aids_recommended',
      deferred: 'deferred',
      declined: 'declined',
    } as const
    return {
      complete: true,
      referralHoldActive: p.outcome === 'medicalReferral',
      notNeededDownstream: {
        steps: ['selection', 'coverage', 'goals', 'fit-rem'],
        reason: reasonMap[p.outcome],
      },
    }
  },
}

describe('QVR-268-AC2f: careVisitWorkspaceStatus pure derivation', () => {
  describe('CARE_WORKSPACE_NOT_NEEDED_REASONS literals (Flo R2 P-6)', () => {
    it('matches exact clinical labels', () => {
      expect(CARE_WORKSPACE_NOT_NEEDED_REASONS).toEqual({
        medical_referral_hold: 'On hold for medical clearance',
        medical_referral: 'Referred to a physician after testing',
        no_aids_recommended: 'No hearing aids recommended',
        deferred: 'Patient deferred',
        declined: 'Patient declined',
      })
    })
  })

  describe('deriveWorkspaceStepStatuses', () => {
    it('returns not_started with no reason for all empty sections', () => {
      const statuses = deriveWorkspaceStepStatuses(makeSections(), testExtractors)
      expect(statuses).toEqual({
        intake: { status: 'not_started' },
        'ear-check': { status: 'not_started' },
        results: { status: 'not_started' },
        selection: { status: 'not_started' },
        coverage: { status: 'not_started' },
        goals: { status: 'not_started' },
        'fit-rem': { status: 'not_started' },
      })
      for (const s of Object.values(statuses)) {
        expect('reason' in s).toBe(false)
      }
    })

    it('uses intrinsic status with and without an extractor and treats unreadable rows as not_started', () => {
      const statuses = deriveWorkspaceStepStatuses(
        makeSections({
          intakeReview: { data: { schemaVersion: 1, done: false }, version: 1 },
          earCheck: { data: { schemaVersion: 1 }, version: 1 },
          resultsOutcome: { data: null, version: 2, unreadable: true },
        }),
        testExtractors,
      )
      expect(statuses.intake).toEqual({ status: 'not_started' })
      expect(statuses['ear-check']).toEqual({ status: 'done' })
      expect(statuses.results).toEqual({ status: 'not_started' })
    })

    it('applies cascade strictly forward and ignores self or upstream targets', () => {
      const backwardExtractor: CareVisitWorkspaceStatusExtractorMap = {
        resultsOutcome: () => ({
          complete: true,
          notNeededDownstream: {
            steps: ['intake', 'ear-check', 'results', 'selection', 'coverage'],
            reason: 'deferred',
          },
        }),
      }
      const statuses = deriveWorkspaceStepStatuses(
        makeSections({
          intakeReview: { data: { schemaVersion: 1 }, version: 1 },
          resultsOutcome: { data: { schemaVersion: 1 }, version: 1 },
        }),
        backwardExtractor,
      )
      expect(statuses.intake).toEqual({ status: 'done' })
      expect(statuses['ear-check']).toEqual({ status: 'not_started' })
      expect(statuses.results).toEqual({ status: 'done' })
      expect(statuses.selection).toEqual({ status: 'not_needed', reason: 'deferred' })
      expect(statuses.coverage).toEqual({ status: 'not_needed', reason: 'deferred' })
      expect(statuses.goals).toEqual({ status: 'not_started' })
    })

    it('gives earlier upstream cascade deterministic precedence over a later cascade', () => {
      const statuses = deriveWorkspaceStepStatuses(
        makeSections({
          intakeReview: { data: { schemaVersion: 1, hold: true }, version: 1 },
          resultsOutcome: { data: { schemaVersion: 1, outcome: 'declined' }, version: 1 },
        }),
        testExtractors,
      )
      expect(statuses.intake).toEqual({ status: 'done' })
      expect(statuses.results).toEqual({ status: 'not_needed', reason: 'medical_referral_hold' })
      expect(statuses.selection).toEqual({
        status: 'not_needed',
        reason: 'medical_referral_hold',
      })
      expect(statuses['fit-rem']).toEqual({
        status: 'not_needed',
        reason: 'medical_referral_hold',
      })
    })

    it('reverses losslessly back to done (populated) and not_started (empty) when hold/outcome clears', () => {
      const heldSections = makeSections({
        intakeReview: { data: { schemaVersion: 1, hold: true }, version: 1 },
        earCheck: { data: { schemaVersion: 1 }, version: 1 },
      })
      expect(deriveWorkspaceStepStatuses(heldSections, testExtractors)['ear-check']).toEqual({
        status: 'not_needed',
        reason: 'medical_referral_hold',
      })

      const clearedSections = makeSections({
        intakeReview: { data: { schemaVersion: 1, hold: false, done: true }, version: 2 },
        earCheck: { data: { schemaVersion: 1 }, version: 1 },
      })
      const afterClear = deriveWorkspaceStepStatuses(clearedSections, testExtractors)
      expect(afterClear['ear-check']).toEqual({ status: 'done' })
      expect(afterClear.results).toEqual({ status: 'not_started' })
      expect('reason' in afterClear['ear-check']).toBe(false)
    })
  })

  describe('deriveActivePriorReferralHold (Bob R2 #2, Flo R2 P-7, BH268P-5)', () => {
    const schemas = { intakeReview: intakeSchema, resultsOutcome: resultsSchema }

    const cases: Array<{
      name: string
      candidates: PriorReferralHoldCandidate[]
      expectedHold: ReturnType<typeof deriveActivePriorReferralHold>['activePriorReferralHold']
      expectedUnknown: boolean
      expectedSkipped: number
    }> = [
      {
        name: 'returns null and not unknown when there are no prior candidates',
        candidates: [],
        expectedHold: null,
        expectedUnknown: false,
        expectedSkipped: 0,
      },
      {
        name: 'returns newest prior intake hold and stops before older visits',
        candidates: [
          {
            visitSlug: 'visit2222222222222222222',
            visitDate: '2026-11-20',
            intakeReview: { schemaVersion: 1, hold: true },
            resultsOutcome: null,
          },
          {
            visitSlug: 'visit1111111111111111111',
            visitDate: '2026-11-01',
            intakeReview: { bad: 'unparseable-never-reached' },
            resultsOutcome: null,
          },
        ],
        expectedHold: {
          visitSlug: 'visit2222222222222222222',
          visitDate: '2026-11-20',
          source: 'intake_hold',
        },
        expectedUnknown: false,
        expectedSkipped: 0,
      },
      {
        name: 'stops on newer clearance and suppresses older active hold',
        candidates: [
          {
            visitSlug: 'visit2222222222222222222',
            visitDate: '2026-11-20',
            intakeReview: { schemaVersion: 1, cleared: true },
            resultsOutcome: null,
          },
          {
            visitSlug: 'visit1111111111111111111',
            visitDate: '2026-11-01',
            intakeReview: { schemaVersion: 1, hold: true },
            resultsOutcome: null,
          },
        ],
        expectedHold: null,
        expectedUnknown: false,
        expectedSkipped: 0,
      },
      {
        name: 'within a single prior visit, active results referral hold beats intake clearance (Flo R2 P-7)',
        candidates: [
          {
            visitSlug: 'visit2222222222222222222',
            visitDate: '2026-11-20',
            intakeReview: { schemaVersion: 1, cleared: true },
            resultsOutcome: { schemaVersion: 1, outcome: 'medicalReferral' },
          },
        ],
        expectedHold: {
          visitSlug: 'visit2222222222222222222',
          visitDate: '2026-11-20',
          source: 'results_referral',
        },
        expectedUnknown: false,
        expectedSkipped: 0,
      },
      {
        name: 'BH268P-5: skips unparseable newer intake row, continues walk to older hold, and sets priorReferralHoldUnknown=true',
        candidates: [
          {
            visitSlug: 'visit3333333333333333333',
            visitDate: '2026-11-25',
            intakeReview: { schemaVersion: 99, unexpected: true },
            resultsOutcome: null,
          },
          {
            visitSlug: 'visit1111111111111111111',
            visitDate: '2026-11-01',
            intakeReview: { schemaVersion: 1, hold: true },
            resultsOutcome: null,
          },
        ],
        expectedHold: {
          visitSlug: 'visit1111111111111111111',
          visitDate: '2026-11-01',
          source: 'intake_hold',
        },
        expectedUnknown: true,
        expectedSkipped: 1,
      },
      {
        name: 'BH268P-5: unparseable prior section with no hold elsewhere returns null hold + priorReferralHoldUnknown=true',
        candidates: [
          {
            visitSlug: 'visit3333333333333333333',
            visitDate: '2026-11-25',
            intakeReview: { corrupted: true },
            resultsOutcome: { corrupted: true },
          },
        ],
        expectedHold: null,
        expectedUnknown: true,
        expectedSkipped: 2,
      },
      {
        name: 'BH268P-5: clearance on intake with unparseable results on same visit still flags priorReferralHoldUnknown=true',
        candidates: [
          {
            visitSlug: 'visit2222222222222222222',
            visitDate: '2026-11-20',
            intakeReview: { schemaVersion: 1, cleared: true },
            resultsOutcome: { schemaVersion: 2, bad: true },
          },
        ],
        expectedHold: null,
        expectedUnknown: true,
        expectedSkipped: 1,
      },
    ]

    for (const tc of cases) {
      it(tc.name, () => {
        const events: PriorReferralHoldUnparseableEvent[] = []
        const result = deriveActivePriorReferralHold(tc.candidates, schemas, testExtractors, (e) =>
          events.push(e),
        )
        expect(result.activePriorReferralHold).toEqual(tc.expectedHold)
        expect(result.priorReferralHoldUnknown).toBe(tc.expectedUnknown)
        expect(result.skippedSectionCount).toBe(tc.expectedSkipped)
        expect(result.reachedWalkLimit).toBe(false)
        expect(events).toHaveLength(tc.expectedSkipped)
        events.forEach((evt, idx) => {
          expect(evt.skippedCount).toBe(idx + 1)
        })
      })
    }

    it('FLO268C-2: sets priorReferralHoldUnknown=true when truncated walk exhausts candidates unresolved', () => {
      const result = deriveActivePriorReferralHold(
        [
          {
            visitSlug: 'visit2525252525252525252',
            visitDate: '2026-11-20',
            intakeReview: { schemaVersion: 1 },
            resultsOutcome: null,
          },
        ],
        schemas,
        testExtractors,
        undefined,
        { truncated: true },
      )
      expect(result).toEqual({
        activePriorReferralHold: null,
        priorReferralHoldUnknown: true,
        skippedSectionCount: 0,
        reachedWalkLimit: true,
      })
    })

    it('FLO268C-2: keeps priorReferralHoldUnknown=false when truncated walk resolves clearance inside the window', () => {
      const result = deriveActivePriorReferralHold(
        [
          {
            visitSlug: 'visit2525252525252525252',
            visitDate: '2026-11-20',
            intakeReview: { schemaVersion: 1, cleared: true },
            resultsOutcome: null,
          },
        ],
        schemas,
        testExtractors,
        undefined,
        { truncated: true },
      )
      expect(result).toEqual({
        activePriorReferralHold: null,
        priorReferralHoldUnknown: false,
        skippedSectionCount: 0,
        reachedWalkLimit: false,
      })
    })

    it('FLO268C-2: keeps priorReferralHoldUnknown=false when truncated walk resolves an active hold inside the window', () => {
      const result = deriveActivePriorReferralHold(
        [
          {
            visitSlug: 'visit2525252525252525252',
            visitDate: '2026-11-20',
            intakeReview: { schemaVersion: 1, hold: true },
            resultsOutcome: null,
          },
        ],
        schemas,
        testExtractors,
        undefined,
        { truncated: true },
      )
      expect(result).toEqual({
        activePriorReferralHold: {
          visitSlug: 'visit2525252525252525252',
          visitDate: '2026-11-20',
          source: 'intake_hold',
        },
        priorReferralHoldUnknown: false,
        skippedSectionCount: 0,
        reachedWalkLimit: false,
      })
    })
  })

  describe('resolveActiveReferralHoldState (Bob R2 #2, Flo R2 P-7)', () => {
    const priorHold = {
      visitSlug: 'prior1111111111111111111',
      visitDate: '2026-11-10',
      source: 'intake_hold' as const,
    }

    it('carries forward activePriorReferralHold when current visit has neither hold nor clearance', () => {
      expect(
        resolveActiveReferralHoldState(makeSections(), '2026-11-30', priorHold, testExtractors),
      ).toEqual({
        active: true,
        origin: 'prior_visit',
        visitSlug: 'prior1111111111111111111',
        visitDate: '2026-11-10',
        source: 'intake_hold',
      })
    })

    it('suppresses prior hold when current visit records clearance, and restores it when clearance is removed', () => {
      const cleared = resolveActiveReferralHoldState(
        makeSections({ intakeReview: { data: { schemaVersion: 1, cleared: true }, version: 1 } }),
        '2026-11-30',
        priorHold,
        testExtractors,
      )
      expect(cleared).toEqual({ active: false })

      const uncleared = resolveActiveReferralHoldState(
        makeSections({ intakeReview: { data: { schemaVersion: 1, cleared: false }, version: 2 } }),
        '2026-11-30',
        priorHold,
        testExtractors,
      )
      expect(uncleared).toEqual({
        active: true,
        origin: 'prior_visit',
        visitSlug: 'prior1111111111111111111',
        visitDate: '2026-11-10',
        source: 'intake_hold',
      })
    })

    it('lets current-visit active hold beat current-visit clearance', () => {
      const state = resolveActiveReferralHoldState(
        makeSections({
          intakeReview: { data: { schemaVersion: 1, cleared: true }, version: 1 },
          resultsOutcome: { data: { schemaVersion: 1, outcome: 'medicalReferral' }, version: 1 },
        }),
        '2026-11-30',
        priorHold,
        testExtractors,
      )
      expect(state).toEqual({
        active: true,
        origin: 'current_visit',
        visitSlug: null,
        visitDate: '2026-11-30',
        source: 'results_referral',
      })
    })

    it('returns inactive when neither current nor prior visit has a hold', () => {
      expect(
        resolveActiveReferralHoldState(makeSections(), '2026-11-30', null, testExtractors),
      ).toEqual({ active: false })
    })
  })

  describe('railModeForAppointmentTypeKey & visibleStepKeysForWorkspace', () => {
    it('maps appointment type keys to rail modes and visible steps', () => {
      expect(railModeForAppointmentTypeKey('testing')).toBe('eval')
      expect(railModeForAppointmentTypeKey('fitting')).toBe('fitting')
      expect(railModeForAppointmentTypeKey('test_and_fit')).toBe('eval_and_fitting')
      expect(railModeForAppointmentTypeKey('other')).toBe('unsupported')
      expect(railModeForAppointmentTypeKey(null)).toBe('unmapped')

      const allSeven: CareVisitWorkspaceStepKey[] = [
        'intake',
        'ear-check',
        'results',
        'selection',
        'coverage',
        'goals',
        'fit-rem',
      ]
      expect(visibleStepKeysForWorkspace('eval', false)).toEqual(allSeven)
      expect(visibleStepKeysForWorkspace('eval', true)).toEqual(allSeven)
      expect(visibleStepKeysForWorkspace('eval_and_fitting', true)).toEqual(allSeven)
      expect(visibleStepKeysForWorkspace('unmapped', false)).toEqual(allSeven)
      expect(visibleStepKeysForWorkspace('fitting', true)).toEqual([
        'intake',
        'ear-check',
        'goals',
        'fit-rem',
      ])
      expect(visibleStepKeysForWorkspace('fitting', false)).toEqual(allSeven)
      expect(visibleStepKeysForWorkspace('unsupported', true)).toEqual([])
    })
  })

  describe('careVisitWorkspace DTO schemas and presenter test-screen allowlist', () => {
    it('recognizes built-in test screens and rejects unknown keys', () => {
      for (const key of CARE_PRESENTER_TEST_SCREEN_KEYS) {
        expect(isKnownCarePresenterTestScreenKey(key)).toBe(true)
      }
      expect(isKnownCarePresenterTestScreenKey('p01-hearing-results')).toBe(false)
      expect(CARE_PRESENTER_SCREEN_GATE_DISABLED).toBe('presenter_screen_gate_disabled')
    })

    it('validates strict GET, PATCH, and conflict payloads', () => {
      const okGet = careVisitWorkspaceResponseSchema.safeParse({
        workspaceSlug: null,
        patientSlug: 'p'.repeat(24),
        visitSlug: 'v'.repeat(24),
        visitDate: '2026-11-30',
        appointmentTypeKey: 'testing',
        appointmentTypeName: 'New Patient Eval',
        railMode: 'eval',
        sections: makeSections(),
        stepStatuses: deriveWorkspaceStepStatuses(makeSections()),
        priorEvaluationContext: null,
        activePriorReferralHold: null,
        priorReferralHoldUnknown: false,
      })
      expect(okGet.success).toBe(true)

      expect(
        patchCareVisitWorkspaceRequestSchema.safeParse({
          sectionKey: 'intakeReview',
          expectedVersion: 0,
          payload: { schemaVersion: 1 },
        }).success,
      ).toBe(true)
      expect(
        patchCareVisitWorkspaceRequestSchema.safeParse({
          sectionKey: 'bogus',
          expectedVersion: 0,
          payload: {},
        }).success,
      ).toBe(false)

      expect(
        patchCareVisitWorkspaceResponseSchema.safeParse({
          workspaceSlug: 'w'.repeat(24),
          sectionKey: 'intakeReview',
          data: { schemaVersion: 1 },
          version: 1,
        }).success,
      ).toBe(true)

      expect(
        careVisitWorkspaceVersionConflictSchema.safeParse({
          code: 'VERSION_CONFLICT',
          sectionKey: 'intakeReview',
          currentVersion: 1,
        }).success,
      ).toBe(true)
    })
  })
})
