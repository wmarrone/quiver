import { describe, expect, it } from 'vitest'
import { FEATURE_KEYS } from '../../featureCatalog.js'
import { questionnaireSchema, type QuestionnaireSchema } from '../../schemas/questionnaires.js'
import { parseAnswerPath } from '../../schemas/questionnaires/answerPath.js'
import {
  ARROW_PATIENT_INTAKE_SLUG,
  ARROW_PATIENT_INTAKE_TITLE,
  CARE_REPORT_CRITICAL_CONCEPTS,
  CLINICALLY_REQUIRED_CONCEPTS,
  DEFAULT_INTAKE_RENDER_TEMPLATES,
  DEFAULT_WELLNESS_ROLLUP_POLICY,
  DSSI11_UNAVAILABLE_STAFF_MESSAGE,
  DSSI11_WITHHELD_STAFF_MESSAGE,
  IMPORTED_CONSENT_KEYS,
  IMPORTED_CONSENT_LABELS,
  INTAKE_CONCEPT_BY_KEY,
  INTAKE_CONCEPT_CATALOG,
  INTAKE_CONCEPT_KEYS,
  OPTIONAL_CONSENT_UNKNOWN_LABEL,
  OPTIONAL_IMPORTED_CONSENT_KEYS,
  RED_FLAG_CONCEPTS,
  REQUIRED_CONSENT_UNKNOWN_LABEL,
  REQUIRED_IMPORTED_CONSENT_KEYS,
  V1_INTAKE_CAPTURE_POLICY,
  collectSchemaAddressablePaths,
  dssi11OutcomeSchema,
  importedConsentRecordSchema,
  importedIntakeSnapshotDtoSchema,
  intakeCompletenessSchema,
  intakeDiscrepancySchema,
  patientIntakeForVisitResponseSchema,
  intakeTemplateRegistryKey,
  isConceptCatalogSourceComplete,
  isIntakeConceptKey,
  isOptionalImportedConsentKey,
  isRequiredImportedConsentKey,
  patientIntakeChartResponseSchema,
  resolveIntakeRenderTemplate,
  resolveOptionalConsentDecision,
  resolveRequiredConsentDecision,
  validateImportedIntakeAnswers,
  validateImportedIntakeSnapshot,
  type ImportedIntakeSnapshotDto,
  type IntakeRenderTemplateRegistry,
} from '../index.js'

const SYNTHETIC_TEMPLATE_V1: QuestionnaireSchema = questionnaireSchema.parse({
  schemaVersion: 1,
  sections: [
    { id: 'sec_about_you', title: 'Section I — About You', order: 1 },
    { id: 'sec_hearing', title: 'Section II — Your Hearing', order: 2 },
    { id: 'sec_medical', title: 'Section IV — Medical Background', order: 3 },
  ],
  scaleDefinitions: [
    {
      id: 'synthetic_scale',
      min: 0,
      max: 3,
      pointLabels: { '0': 'None', '1': 'Low', '2': 'Moderate', '3': 'High' },
    },
  ],
  questions: [
    {
      id: 'full_name',
      sectionId: 'sec_about_you',
      order: 1,
      type: 'free_text',
      prompt: 'Full name',
      required: true,
    },
    {
      id: 'dob',
      sectionId: 'sec_about_you',
      order: 2,
      type: 'date',
      prompt: 'Date of birth',
      required: true,
    },
    {
      id: 'phone',
      sectionId: 'sec_about_you',
      order: 3,
      type: 'composite',
      prompt: 'Phone',
      required: false,
      subFields: [
        { id: 'number', type: 'free_text', prompt: 'Phone number', required: true },
        {
          id: 'type',
          type: 'single_select',
          prompt: 'Phone type',
          required: false,
          options: [
            { code: 'mobile', label: 'Mobile' },
            { code: 'landline', label: 'Landline' },
            { code: 'work', label: 'Work' },
          ],
        },
      ],
    },
    {
      id: 'hearing_onset_pattern',
      sectionId: 'sec_hearing',
      order: 4,
      type: 'single_select',
      prompt: 'Onset pattern',
      required: false,
      options: [
        { code: 'gradual', label: 'Gradual' },
        { code: 'sudden', label: 'Sudden' },
        { code: 'unsure', label: 'Unsure' },
      ],
    },
    {
      id: 'ear_surgery',
      sectionId: 'sec_hearing',
      order: 5,
      type: 'boolean',
      prompt: 'Prior ear surgery',
      required: false,
    },
    {
      id: 'synthetic_grid',
      sectionId: 'sec_hearing',
      order: 6,
      type: 'scale_grid',
      prompt: 'Synthetic test scale grid',
      required: false,
      rows: [
        { id: 'row_a', prompt: 'Row A', scaleDefinitionId: 'synthetic_scale', required: false },
      ],
    },
    {
      id: 'medical_history',
      sectionId: 'sec_medical',
      order: 7,
      type: 'row_grid',
      prompt: 'Medical history',
      required: true,
      columns: [
        { id: 'present', type: 'boolean', prompt: 'Yes / No', required: false },
        { id: 'details', type: 'free_text', prompt: 'Details', required: false },
        { id: 'medication', type: 'free_text', prompt: 'Medication', required: false },
      ],
      rows: [{ id: 'diabetes', prompt: 'Diabetes' }],
    },
  ],
})

const SYNTHETIC_REGISTRY: IntakeRenderTemplateRegistry = Object.freeze({
  [intakeTemplateRegistryKey('arrow-patient-intake', 1)]: SYNTHETIC_TEMPLATE_V1,
})

function buildSnapshot(
  overrides: Partial<ImportedIntakeSnapshotDto> = {},
): ImportedIntakeSnapshotDto {
  return {
    snapshotSlug: 'snap_test_01',
    patientSlug: 'pat_test_01',
    source: 'suno',
    sourceFormId: '3063',
    submittedAt: '2026-11-15T14:30:00.000Z',
    importedAt: '2026-11-15T15:00:00.000Z',
    definitionSlug: 'arrow-patient-intake',
    definitionVersion: 1,
    mappingVersion: 'map-v1',
    header: {
      submittedName: 'Jane Synthetic',
      submittedEmail: 'jane@example.test',
    },
    answers: {
      full_name: 'Jane Synthetic',
      dob: '1960-04-12',
      'phone.number': '555-0100',
      'phone.type': 'mobile',
      hearing_onset_pattern: 'gradual',
      ear_surgery: false,
      'synthetic_grid.row_a': 2,
      'medical_history.diabetes.present': true,
      'medical_history.diabetes.details': 'Type 2',
    },
    sectionVerification: {
      '1': 'verified',
      '2': 'verified',
      '3': 'unverified',
      '4': 'unverified',
    },
    conceptVerification: {
      'medical_history.diabetes.present': 'unverified',
    },
    discrepancies: [{ conceptKey: 'phone.number', flag: 'differs_from_cdr' }],
    completeness: {
      status: 'complete',
      missingRequired: [],
    },
    dssi11: {
      status: 'unavailable',
      reason: 'unverified_mapping',
    },
    importedConsents: [
      {
        consentKey: 'npp_receipt',
        status: 'agreed',
        effectiveDecision: 'agreed',
        optedOutByDefault: false,
        signerName: 'Jane Synthetic',
        proxyRelationship: null,
        signedDate: '2026-11-15',
        source: 'suno',
        sourceFormId: '3063',
        wordingText: 'HIPAA Privacy Notice text',
      },
      {
        consentKey: 'marketing_communication',
        status: 'unknown',
        effectiveDecision: 'declined',
        optedOutByDefault: true,
        signerName: null,
        proxyRelationship: null,
        signedDate: null,
        source: 'suno',
        sourceFormId: '3063',
        wordingText: null,
      },
    ],
    unmappedAnswers: [
      { sourceKey: 'q_custom_1', sourceLabel: 'Extra note', rawValue: 'Prefers afternoon' },
    ],
    ...overrides,
  }
}

describe('QVR-45 canonical intake concept catalog (AC1, AC2, FLO45-7, FLO45P-6)', () => {
  it('uses lowercase snake_case AnswerPath keys with zero duplicates and zero section prefixes', () => {
    expect(ARROW_PATIENT_INTAKE_SLUG).toBe('arrow-patient-intake')
    expect(ARROW_PATIENT_INTAKE_SLUG.length).toBeLessThanOrEqual(24)
    expect(ARROW_PATIENT_INTAKE_TITLE).toBe('Arrow Patient Intake')

    const seen = new Set<string>()
    for (const entry of INTAKE_CONCEPT_CATALOG) {
      expect(() => parseAnswerPath(entry.key)).not.toThrow()
      expect(seen.has(entry.key)).toBe(false)
      seen.add(entry.key)
      expect(entry.key).not.toMatch(/^(about_you|hearing|health|medical)\./)
      expect(entry.key).toBe(entry.key.toLowerCase())
      expect(isIntakeConceptKey(entry.key)).toBe(true)
      expect(INTAKE_CONCEPT_BY_KEY.get(entry.key)).toBe(entry)
    }
    expect(INTAKE_CONCEPT_KEYS.length).toBe(INTAKE_CONCEPT_CATALOG.length)
    expect(isIntakeConceptKey('not_a_real_concept')).toBe(false)
  })

  it('pins the exact 11 clinically required concepts per FLO45-7 and 6 red-flag concepts', () => {
    expect(RED_FLAG_CONCEPTS).toEqual([
      'hearing_asymmetry',
      'hearing_onset_pattern',
      'ear_infections',
      'ear_surgery',
      'ear_trauma_shape',
      'dizziness_imbalance_falls',
    ])
    expect(CLINICALLY_REQUIRED_CONCEPTS).toEqual([
      'full_name',
      'dob',
      'phone.number',
      'reason_for_visit',
      'hearing_difficulty_laterality',
      'hearing_asymmetry',
      'hearing_onset_pattern',
      'ear_infections',
      'ear_surgery',
      'ear_trauma_shape',
      'dizziness_imbalance_falls',
    ])
  })

  it('marks split Suno name and address concepts as many-to-one (FLO45-10)', () => {
    expect(INTAKE_CONCEPT_BY_KEY.get('full_name')?.manyToOneFromSuno).toBe(true)
    expect(INTAKE_CONCEPT_BY_KEY.get('address')?.manyToOneFromSuno).toBe(true)
  })

  it('holds waterloo3063Source as null under FLO45P-6 without defaulting to no_source', () => {
    expect(CARE_REPORT_CRITICAL_CONCEPTS.length).toBeGreaterThan(0)
    expect(isConceptCatalogSourceComplete()).toBe(false)
    for (const entry of INTAKE_CONCEPT_CATALOG) {
      expect(entry.waterloo3063Source).toBeNull()
    }

    const completeCatalog = [
      {
        ...INTAKE_CONCEPT_BY_KEY.get('hearing_asymmetry')!,
        waterloo3063Source: { kind: 'suno_3063' as const, fieldId: '3063_q_asym' },
      },
      {
        ...INTAKE_CONCEPT_BY_KEY.get('ear_surgery')!,
        waterloo3063Source: { kind: 'no_source' as const },
      },
    ]
    expect(isConceptCatalogSourceComplete(completeCatalog)).toBe(true)
    expect(isConceptCatalogSourceComplete([])).toBe(false)
  })

  it('does not add a cdr.patient-intake.read feature key (BH45P-2)', () => {
    expect(FEATURE_KEYS as readonly string[]).not.toContain('cdr.patient-intake.read')
  })

  it('keeps Decision 9 / 11 / 1 seams free of hardcoded clinical thresholds (FLO45-9)', () => {
    expect(DEFAULT_WELLNESS_ROLLUP_POLICY).toBeNull()
    expect(V1_INTAKE_CAPTURE_POLICY).toEqual({
      mode: 'suno_import_only',
      careNativeCaptureEnabled: false,
    })
  })
})

describe('QVR-45 imported consents contract (AC5, FLO45-5, FLO45P-3)', () => {
  it('defines the 4 required and 2 optional consents with exact display labels', () => {
    expect(REQUIRED_IMPORTED_CONSENT_KEYS).toEqual([
      'npp_receipt',
      'evaluation_treatment',
      'financial_agreement',
      'release_of_information',
    ])
    expect(OPTIONAL_IMPORTED_CONSENT_KEYS).toEqual([
      'marketing_communication',
      'photo_video_release',
    ])
    expect(IMPORTED_CONSENT_KEYS).toHaveLength(6)
    for (const key of IMPORTED_CONSENT_KEYS) {
      expect(IMPORTED_CONSENT_LABELS[key].length).toBeGreaterThan(0)
    }
    expect(isRequiredImportedConsentKey('npp_receipt')).toBe(true)
    expect(isRequiredImportedConsentKey('marketing_communication')).toBe(false)
    expect(isOptionalImportedConsentKey('photo_video_release')).toBe(true)
    expect(isOptionalImportedConsentKey('npp_receipt')).toBe(false)
    expect(REQUIRED_CONSENT_UNKNOWN_LABEL).toBe('Not recorded in Suno')
    expect(OPTIONAL_CONSENT_UNKNOWN_LABEL).toBe('Not recorded: treated as opted out')
  })

  it('defaults unknown/blank optional consents to declined with optedOutByDefault: true', () => {
    for (const raw of [undefined, null, '', '   ', 'unknown', 'maybe']) {
      expect(resolveOptionalConsentDecision(raw)).toEqual({
        status: 'unknown',
        effectiveDecision: 'declined',
        optedOutByDefault: true,
      })
    }
    expect(resolveOptionalConsentDecision('agreed')).toEqual({
      status: 'agreed',
      effectiveDecision: 'agreed',
      optedOutByDefault: false,
    })
    expect(resolveOptionalConsentDecision('declined')).toEqual({
      status: 'declined',
      effectiveDecision: 'declined',
      optedOutByDefault: false,
    })
  })

  it('keeps unknown required consents as effectiveDecision: null (FLO45P-3)', () => {
    for (const raw of [undefined, null, '', 'unknown', 'other']) {
      expect(resolveRequiredConsentDecision(raw)).toEqual({
        status: 'unknown',
        effectiveDecision: null,
        optedOutByDefault: false,
      })
    }
    expect(resolveRequiredConsentDecision('AGREED')).toEqual({
      status: 'agreed',
      effectiveDecision: 'agreed',
      optedOutByDefault: false,
    })
    expect(resolveRequiredConsentDecision('declined')).toEqual({
      status: 'declined',
      effectiveDecision: 'declined',
      optedOutByDefault: false,
    })
  })

  it('rejects inconsistent consent decision invariants in Zod validation', () => {
    const base = {
      signerName: null,
      proxyRelationship: null,
      signedDate: null,
      source: 'suno' as const,
      sourceFormId: '3063',
      wordingText: null,
    }

    // Required consent unknown cannot guess agreed/declined
    expect(
      importedConsentRecordSchema.safeParse({
        ...base,
        consentKey: 'npp_receipt',
        status: 'unknown',
        effectiveDecision: 'declined',
        optedOutByDefault: false,
      }).success,
    ).toBe(false)

    // Required consent unknown with null effectiveDecision passes
    expect(
      importedConsentRecordSchema.safeParse({
        ...base,
        consentKey: 'npp_receipt',
        status: 'unknown',
        effectiveDecision: null,
        optedOutByDefault: false,
      }).success,
    ).toBe(true)

    // Optional consent unknown must be declined + optedOutByDefault: true
    expect(
      importedConsentRecordSchema.safeParse({
        ...base,
        consentKey: 'marketing_communication',
        status: 'unknown',
        effectiveDecision: 'agreed',
        optedOutByDefault: true,
      }).success,
    ).toBe(false)
    expect(
      importedConsentRecordSchema.safeParse({
        ...base,
        consentKey: 'marketing_communication',
        status: 'unknown',
        effectiveDecision: 'declined',
        optedOutByDefault: false,
      }).success,
    ).toBe(false)

    // Known optional consent must match status and set optedOutByDefault: false
    expect(
      importedConsentRecordSchema.safeParse({
        ...base,
        consentKey: 'photo_video_release',
        status: 'agreed',
        effectiveDecision: 'declined',
        optedOutByDefault: false,
      }).success,
    ).toBe(false)
    expect(
      importedConsentRecordSchema.safeParse({
        ...base,
        consentKey: 'photo_video_release',
        status: 'agreed',
        effectiveDecision: 'agreed',
        optedOutByDefault: true,
      }).success,
    ).toBe(false)
    expect(
      importedConsentRecordSchema.safeParse({
        ...base,
        consentKey: 'photo_video_release',
        status: 'declined',
        effectiveDecision: 'declined',
        optedOutByDefault: false,
      }).success,
    ).toBe(true)
  })
})

describe('QVR-45 template registry & snapshot answer shape validation (Bob fold-in 2, 3, R2 L1)', () => {
  it('keeps DEFAULT_INTAKE_RENDER_TEMPLATES empty under FLO45P-6 and resolves versioned registry entries safely', () => {
    expect(Object.keys(DEFAULT_INTAKE_RENDER_TEMPLATES)).toEqual([])
    expect(resolveIntakeRenderTemplate('arrow-patient-intake', 1)).toBeNull()
    expect(resolveIntakeRenderTemplate('toString', 1, SYNTHETIC_REGISTRY)).toBeNull()
    expect(resolveIntakeRenderTemplate('arrow-patient-intake', 1, SYNTHETIC_REGISTRY)).toBe(
      SYNTHETIC_TEMPLATE_V1,
    )
    expect(resolveIntakeRenderTemplate('arrow-patient-intake', 2, SYNTHETIC_REGISTRY)).toBeNull()
    expect(collectSchemaAddressablePaths(SYNTHETIC_TEMPLATE_V1)).toEqual([
      'full_name',
      'dob',
      'phone.number',
      'phone.type',
      'hearing_onset_pattern',
      'ear_surgery',
      'synthetic_grid.row_a',
      'medical_history.diabetes.present',
      'medical_history.diabetes.details',
      'medical_history.diabetes.medication',
    ])
  })

  it('QVR-45-SHAPE: validates present answers against item types, allows missing answers, and rejects unknown keys', () => {
    // (a) Valid answers pass
    const validResult = validateImportedIntakeAnswers(SYNTHETIC_TEMPLATE_V1, {
      full_name: 'Jane Synthetic',
      dob: '1960-04-12',
      'phone.number': '555-0100',
      'phone.type': 'mobile',
      hearing_onset_pattern: 'sudden',
      ear_surgery: true,
      'synthetic_grid.row_a': 3,
      'medical_history.diabetes.present': false,
    })
    expect(validResult.ok).toBe(true)

    // (b) Missing / absent / null / empty answers pass (FLO45-4 — never reject incomplete import)
    const missingResult = validateImportedIntakeAnswers(SYNTHETIC_TEMPLATE_V1, {
      full_name: null,
      dob: undefined,
      'phone.number': '   ',
    })
    expect(missingResult.ok).toBe(true)

    // (c) Malformed present values fail against item-type schemas
    const malformedResult = validateImportedIntakeAnswers(SYNTHETIC_TEMPLATE_V1, {
      dob: '04/12/1960',
      'phone.type': 'pager',
      ear_surgery: 'yes',
      'synthetic_grid.row_a': 99,
      'medical_history.diabetes.present': 'nope',
    })
    expect(malformedResult.ok).toBe(false)
    if (!malformedResult.ok) {
      const failedKeys = malformedResult.errors.map((e) => e.questionId)
      expect(failedKeys).toEqual([
        'dob',
        'phone.type',
        'ear_surgery',
        'synthetic_grid.row_a',
        'medical_history.diabetes.present',
      ])
    }

    // (d) Unknown keys fail validation (unmapped answers belong in unmappedAnswers)
    const unknownResult = validateImportedIntakeAnswers(SYNTHETIC_TEMPLATE_V1, {
      full_name: 'Jane Synthetic',
      not_a_template_path: 'abc',
    })
    expect(unknownResult.ok).toBe(false)
    if (!unknownResult.ok) {
      expect(unknownResult.errors).toContainEqual({
        questionId: '_unknown',
        message: 'Unknown answer key',
        count: 1,
      })
    }

    // (e) Oversized free-text emits specific answer-issue message
    const tooLong = validateImportedIntakeAnswers(SYNTHETIC_TEMPLATE_V1, {
      full_name: 'a'.repeat(5001),
    })
    expect(tooLong.ok).toBe(false)
    if (!tooLong.ok) {
      expect(tooLong.errors[0]?.message).toBe('Answer is too long')
    }
  })

  it('QVR-45-SHAPE (Bob R2 L1): parses chart response even when one snapshot has invalid answers, and isolates error per snapshot', () => {
    const goodSnapshot = buildSnapshot({ snapshotSlug: 'snap_good' })
    const badSnapshot = buildSnapshot({
      snapshotSlug: 'snap_bad',
      answers: { dob: 'not-a-date' },
    })
    const unknownVersionSnapshot = buildSnapshot({
      snapshotSlug: 'snap_v99',
      definitionVersion: 99,
    })

    const chartParse = patientIntakeChartResponseSchema.safeParse({
      status: 'connected',
      snapshots: [goodSnapshot, badSnapshot, unknownVersionSnapshot],
    })
    expect(chartParse.success).toBe(true)

    expect(
      patientIntakeChartResponseSchema.safeParse({
        status: 'inactive',
        snapshots: [],
      }).success,
    ).toBe(false)

    const goodCheck = validateImportedIntakeSnapshot(goodSnapshot, SYNTHETIC_REGISTRY)
    expect(goodCheck.ok).toBe(true)
    expect(goodCheck.templateStatus).toBe('resolved')

    const badCheck = validateImportedIntakeSnapshot(badSnapshot, SYNTHETIC_REGISTRY)
    expect(badCheck.ok).toBe(false)
    expect(badCheck.templateStatus).toBe('invalid_answers')
    expect(badCheck.errors.map((e) => e.questionId)).toEqual(['dob'])

    const unknownCheck = validateImportedIntakeSnapshot(unknownVersionSnapshot, SYNTHETIC_REGISTRY)
    expect(unknownCheck.ok).toBe(true)
    expect(unknownCheck.templateStatus).toBe('unsupported_version')
  })

  it('enforces BH45R-3 (discrepancies hold only conceptKey + flag) and completeness invariants', () => {
    expect(
      intakeDiscrepancySchema.safeParse({
        conceptKey: 'phone.number',
        flag: 'differs_from_cdr',
        intakeValue: '555-0100',
      }).success,
    ).toBe(false)

    expect(
      intakeCompletenessSchema.safeParse({
        status: 'complete',
        missingRequired: [{ conceptKey: 'dob', label: 'Date of birth' }],
      }).success,
    ).toBe(false)

    expect(
      intakeCompletenessSchema.safeParse({
        status: 'incomplete',
        missingRequired: [],
      }).success,
    ).toBe(false)

    expect(importedIntakeSnapshotDtoSchema.safeParse(buildSnapshot()).success).toBe(true)
  })

  it('validates DSSI-11 outcome shapes and pins exact FLO45P-4 staff strings without SME jargon', () => {
    expect(DSSI11_WITHHELD_STAFF_MESSAGE).toBe(
      "DSSI-11 score withheld: this form's wording or answer options differ from the published DSSI-11. Answers are shown below and flagged for clinical review.",
    )
    expect(DSSI11_WITHHELD_STAFF_MESSAGE).not.toMatch(/\bSME\b/i)
    expect(DSSI11_UNAVAILABLE_STAFF_MESSAGE).toBe('DSSI-11 score not available.')

    expect(
      dssi11OutcomeSchema.safeParse({
        status: 'scored',
        score: 28,
        band: null,
        provenance: { kind: 'module', moduleName: 'dssi11', moduleVersion: '1.0.0' },
      }).success,
    ).toBe(true)
    expect(
      dssi11OutcomeSchema.safeParse({
        status: 'withheld',
        reason: 'wording_mismatch',
        mismatches: ['item_1'],
        flaggedForClinicalReview: true,
        provenance: { kind: 'module', moduleName: 'dssi11', moduleVersion: '1.0.0' },
      }).success,
    ).toBe(true)
    expect(
      dssi11OutcomeSchema.safeParse({
        status: 'unavailable',
        reason: 'not_present',
      }).success,
    ).toBe(true)
  })

  it('QVR-222 AC 2 & AC 11: validates discrepanciesChecked, latestSubmittedAt, and discrepancyRecordValues on visit read', () => {
    const valid = patientIntakeForVisitResponseSchema.safeParse({
      status: 'connected',
      assignmentActive: true,
      snapshot: buildSnapshot(),
      discrepanciesChecked: true,
      latestSubmittedAt: '2026-12-09T14:00:00.000Z',
      discrepancyRecordValues: {
        full_name: 'Pat Example',
        address: '100 Main St, Austin, TX 78701',
      },
    })
    expect(valid.success).toBe(true)

    const withInsuranceKey = patientIntakeForVisitResponseSchema.safeParse({
      status: 'connected',
      assignmentActive: true,
      snapshot: buildSnapshot(),
      discrepanciesChecked: true,
      latestSubmittedAt: '2026-12-09T14:00:00.000Z',
      discrepancyRecordValues: {
        insurance_carrier: 'Not allowed in v1',
      },
    })
    expect(withInsuranceKey.success).toBe(false)
  })
})
