import { describe, expect, it } from 'vitest'
import { PLATFORM_SETTING_BY_KEY } from '../../platformSettingsCatalog.js'
import {
  ARROW_PATIENT_INTAKE_SLUG,
  DSSI11_PUBLISHED_REFERENCE,
  DSSI11_UNAVAILABLE_STAFF_MESSAGE,
  UNMATCHED_INTAKE_BANNER,
  UNMATCHED_MISSING_PATIENT_ID_HINT,
  UNMATCHED_REASON_LABELS,
  UNMATCHED_RETRY_EXPIRED_HINT,
  checkDssi11WordingAndBands,
  dssi11OutcomeSchema,
  importedIntakeSnapshotDtoSchema,
  patientIntakeChartResponseSchema,
  patientIntakeForVisitResponseSchema,
  sunoFormIdSchema,
  unmatchedIntakeListResponseSchema,
  upsertIntakeAssignmentRequestSchema,
  type Dssi11PublishedReference,
} from '../index.js'

describe('QVR-221 intake import contracts', () => {
  describe('sunoFormIdSchema (BH221P-1)', () => {
    it('accepts alphanumeric, underscore, and hyphen IDs', () => {
      expect(sunoFormIdSchema.parse('  form_123-A  ')).toBe('form_123-A')
    })

    it.each(['../secret', '3063/sub', '3063?a=1', '3063%2f1', 'form with space', ''])(
      'rejects unsafe or empty formId %j',
      (bad) => {
        expect(sunoFormIdSchema.safeParse(bad).success).toBe(false)
      },
    )
  })

  describe('upsertIntakeAssignmentRequestSchema (Bob item 6b)', () => {
    const basePayload = {
      sunoFormId: 'form-100',
      sunoFormTitle: 'Synthetic Intake',
      definitionSlug: ARROW_PATIENT_INTAKE_SLUG,
      definitionVersion: 1,
      sourceSchemaFingerprint: 'a'.repeat(64),
      sourceSchema: { formId: 'form-100', title: 'Synthetic Intake', questions: [] },
      headerRoles: {
        submittedNameQuestionIds: [],
        submittedEmailQuestionId: null,
        ignoredPracticeQuestionIds: [],
      },
      conceptMappings: [],
      consentMappings: [],
      sectionVerification: {
        '1': 'verified',
        '2': 'verified',
        '3': 'unverified',
        '4': 'verified',
      },
      dssi11Mapping: null,
    } as const

    it('accepts arrow-patient-intake definitionSlug', () => {
      expect(upsertIntakeAssignmentRequestSchema.safeParse(basePayload).success).toBe(true)
    })

    it('rejects stub-patient-intake and any non-arrow definitionSlug', () => {
      expect(
        upsertIntakeAssignmentRequestSchema.safeParse({
          ...basePayload,
          definitionSlug: 'stub-patient-intake',
        }).success,
      ).toBe(false)
    })
  })

  describe('DSSI-11 published reference gate (FLO45P-6 / MQ1 / FLO221C-3)', () => {
    it('keeps DSSI11_PUBLISHED_REFERENCE null until MQ1 arrives', () => {
      expect(DSSI11_PUBLISHED_REFERENCE).toBeNull()
    })

    it('rejects incomplete_items as a withheld reason and accepts provisional missing_items as unavailable (FLO221C-3)', () => {
      expect(
        dssi11OutcomeSchema.safeParse({
          status: 'withheld',
          reason: 'incomplete_items',
          mismatches: [],
          flaggedForClinicalReview: true,
          provenance: { kind: 'module', moduleName: 'dssi11', moduleVersion: '1.0' },
        }).success,
      ).toBe(false)

      expect(
        dssi11OutcomeSchema.parse({
          status: 'unavailable',
          reason: 'missing_items',
        }),
      ).toEqual({ status: 'unavailable', reason: 'missing_items' })

      expect(DSSI11_UNAVAILABLE_STAFF_MESSAGE).toBe('DSSI-11 score not available.')
    })

    it('documents both the patient chart and the Unmatched intake tab on patient_intake_view_enabled helpText (Flo nit)', () => {
      const def = PLATFORM_SETTING_BY_KEY.get('platform.patient_intake_view_enabled')
      expect(def?.helpText).toContain('and the Unmatched intake tab')
    })

    it('detects wording and option-band mismatches against a synthetic reference', () => {
      const ref: Dssi11PublishedReference = {
        edition: 'synthetic-test',
        moduleVersion: 'test-1',
        items: [{ itemKey: 'item_1', prompt: 'Synthetic prompt one' }],
        optionBands: [
          { label: 'Never', points: 0 },
          { label: 'Always', points: 4 },
        ],
        scoreBands: [{ min: 0, max: 4, label: 'Low' }],
      }

      expect(
        checkDssi11WordingAndBands(
          [{ itemKey: 'item_1', observedPrompt: '  synthetic  prompt ONE ' }],
          [
            { label: 'Never', points: 0 },
            { label: 'Always', points: 4 },
          ],
          ref,
        ),
      ).toEqual({ ok: true, mismatches: [] })

      expect(
        checkDssi11WordingAndBands(
          [{ itemKey: 'item_1', observedPrompt: 'Altered prompt' }],
          [
            { label: 'Never', points: 0 },
            { label: 'Always', points: 4 },
          ],
          ref,
        ),
      ).toMatchObject({ ok: false, reason: 'wording_mismatch' })

      expect(
        checkDssi11WordingAndBands(
          [{ itemKey: 'item_1', observedPrompt: 'Synthetic prompt one' }],
          [
            { label: 'Never', points: 0 },
            { label: 'Sometimes', points: 4 },
          ],
          ref,
        ),
      ).toMatchObject({ ok: false, reason: 'option_band_mismatch' })
    })
  })

  describe('unmatched intake copy and response contracts (FLO221P-6, FLO221P2-1)', () => {
    it('exports exact Flo banner, reason labels, and hints', () => {
      expect(UNMATCHED_INTAKE_BANNER).toBe(
        'View only. Fix the patient link in Suno. The intake attaches to the chart on the next sync.',
      )
      expect(UNMATCHED_REASON_LABELS).toEqual({
        patient_not_synced: 'Patient not synced yet',
        missing_patient_id: 'No patient link on the submission',
      })
      expect(UNMATCHED_MISSING_PATIENT_ID_HINT).toBe(
        "Suno can't link this one automatically. Tell your Arrow Care admin.",
      )
      expect(UNMATCHED_RETRY_EXPIRED_HINT).toBe(
        'No longer retried automatically. Tell your Arrow Care admin.',
      )
    })

    it('validates per-submission unmatched list and visit-scoped snapshot contracts', () => {
      const listRes = unmatchedIntakeListResponseSchema.parse({
        status: 'connected',
        assignmentActive: false,
        items: [
          {
            snapshotSlug: 'isn_test1',
            sunoSubmissionId: 'sub-101',
            sunoPatientId: 'pat-55',
            sunoFormId: 'form-100',
            snapshotVersion: 2,
            submittedName: 'Alex Sample',
            submittedEmail: 'alex@example.test',
            originalSubmittedAt: '2026-10-01T12:00:00.000Z',
            submittedAt: '2026-10-02T12:00:00.000Z',
            importedAt: '2026-10-02T12:05:00.000Z',
            unmatchedReason: 'patient_not_synced',
            retryExpired: true,
          },
        ],
        page: 1,
        pageSize: 25,
        total: 1,
      })
      expect(listRes.items).toHaveLength(1)

      const visitRes = patientIntakeForVisitResponseSchema.parse({
        status: 'connected',
        assignmentActive: true,
        snapshot: null,
      })
      expect(visitRes.snapshot).toBeNull()

      const chartRes = patientIntakeChartResponseSchema.parse({
        status: 'not_connected',
        assignmentActive: false,
        snapshots: [],
      })
      expect(chartRes.status).toBe('not_connected')
      if (chartRes.status === 'not_connected') {
        expect(chartRes.assignmentActive).toBe(false)
      }

      const dto = importedIntakeSnapshotDtoSchema.parse({
        snapshotSlug: 'isn_test2',
        patientSlug: 'pat_test1',
        visitSlug: 'vis_test1',
        snapshotVersion: 2,
        source: 'suno',
        sourceFormId: 'form-100',
        submittedAt: '2026-10-02T12:00:00.000Z',
        importedAt: '2026-10-02T12:05:00.000Z',
        definitionSlug: ARROW_PATIENT_INTAKE_SLUG,
        definitionVersion: 1,
        mappingVersion: '1',
        header: {
          submittedName: 'Alex Sample',
          submittedEmail: 'alex@example.test',
        },
        answers: {},
        sectionVerification: {
          '1': 'verified',
          '2': 'verified',
          '3': 'unverified',
          '4': 'verified',
        },
        conceptVerification: {},
        discrepancies: [],
        completeness: {
          status: 'complete',
          missingRequired: [],
        },
        dssi11: { status: 'unavailable', reason: 'unverified_mapping' },
        importedConsents: [],
        unmappedAnswers: [],
      })
      expect(dto.snapshotVersion).toBe(2)
      expect(dto.visitSlug).toBe('vis_test1')
    })
  })
})
