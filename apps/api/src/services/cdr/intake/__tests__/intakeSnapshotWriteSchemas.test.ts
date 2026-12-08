import { describe, expect, it } from 'vitest'
import {
  validateIntakeDriftEventWriteColumns,
  validateIntakeMappingVersionWriteColumns,
  validateIntakeSnapshotWriteColumns,
} from '../intakeSnapshotWriteSchemas'

const VALID_SNAPSHOT_COLS = {
  sectionVerificationJson: {
    '1': 'verified',
    '2': 'unverified',
    '3': 'unverified',
    '4': 'unverified',
  },
  conceptVerificationJson: {
    full_name: 'verified',
    dob: 'unverified',
  },
  completenessJson: {
    status: 'incomplete',
    missingRequired: [{ conceptKey: 'phone.number', label: 'Primary phone' }],
  },
  dssi11Json: { status: 'unavailable', reason: 'unverified_mapping' },
  importedConsentsJson: [],
  unmappedAnswersJson: [],
} as const

describe('intakeSnapshotWriteSchemas (AC8(7), BH221P-2, FLO221C-3)', () => {
  it('accepts valid strict snapshot write columns including provisional missing_items unavailable', () => {
    const out = validateIntakeSnapshotWriteColumns({
      ...VALID_SNAPSHOT_COLS,
      dssi11Json: { status: 'unavailable', reason: 'missing_items' },
    })
    expect(out.dssi11Json).toEqual({ status: 'unavailable', reason: 'missing_items' })
  })

  it('rejects unknown keys on sectionVerificationJson, completenessJson, and dssi11Json', () => {
    expect(() =>
      validateIntakeSnapshotWriteColumns({
        ...VALID_SNAPSHOT_COLS,
        sectionVerificationJson: {
          ...VALID_SNAPSHOT_COLS.sectionVerificationJson,
          '5': 'verified',
        },
      }),
    ).toThrow()

    expect(() =>
      validateIntakeSnapshotWriteColumns({
        ...VALID_SNAPSHOT_COLS,
        completenessJson: {
          status: 'complete',
          missingRequired: [],
          patientNote: 'free text not allowed',
        },
      }),
    ).toThrow()

    expect(() =>
      validateIntakeSnapshotWriteColumns({
        ...VALID_SNAPSHOT_COLS,
        dssi11Json: {
          status: 'withheld',
          reason: 'incomplete_items',
          mismatches: [],
          flaggedForClinicalReview: true,
          provenance: { kind: 'module', moduleName: 'dssi11', moduleVersion: '1.0' },
        },
      }),
    ).toThrow()
  })

  it('rejects invalid concept verification keys or values', () => {
    expect(() =>
      validateIntakeSnapshotWriteColumns({
        ...VALID_SNAPSHOT_COLS,
        conceptVerificationJson: {
          full_name: 'patient free text',
        },
      }),
    ).toThrow()
  })

  it('rejects unknown keys and non-ID free text on drift event write columns', () => {
    expect(
      validateIntakeDriftEventWriteColumns({
        unknownQuestionIdsJson: ['q_1', 'field-2'],
        missingQuestionIdsJson: ['q_3'],
        changedOptionQuestionIdsJson: [],
      }),
    ).toEqual({
      unknownQuestionIdsJson: ['q_1', 'field-2'],
      missingQuestionIdsJson: ['q_3'],
      changedOptionQuestionIdsJson: [],
    })

    expect(() =>
      validateIntakeDriftEventWriteColumns({
        unknownQuestionIdsJson: ['Patient said: ringing in left ear'],
        missingQuestionIdsJson: [],
        changedOptionQuestionIdsJson: [],
      }),
    ).toThrow()

    expect(() =>
      validateIntakeDriftEventWriteColumns({
        unknownQuestionIdsJson: [],
        missingQuestionIdsJson: [],
        changedOptionQuestionIdsJson: ['../traversal'],
      }),
    ).toThrow()
  })

  it('enforces strict mapping version write columns', () => {
    const valid = validateIntakeMappingVersionWriteColumns({
      sourceSchemaJson: {
        formId: 'syn_form_1',
        title: 'Synthetic Form',
        questions: [
          {
            questionId: 'q_1',
            label: 'Full Name',
            fieldType: 'text',
            required: true,
            options: [],
          },
        ],
      },
      headerRolesJson: {
        submittedNameQuestionIds: ['q_1'],
        submittedEmailQuestionId: null,
        ignoredPracticeQuestionIds: [],
      },
      conceptMappingsJson: [],
      consentMappingsJson: [],
      sectionVerificationJson: {
        '1': 'verified',
        '2': 'unverified',
        '3': 'unverified',
        '4': 'unverified',
      },
      dssi11MappingJson: null,
    })
    expect(valid.sourceSchemaJson.formId).toBe('syn_form_1')

    expect(() =>
      validateIntakeMappingVersionWriteColumns({
        sourceSchemaJson: {
          formId: '../bad',
          title: null,
          questions: [],
        },
        headerRolesJson: {
          submittedNameQuestionIds: [],
          submittedEmailQuestionId: null,
          ignoredPracticeQuestionIds: [],
        },
        conceptMappingsJson: [],
        consentMappingsJson: [],
        sectionVerificationJson: {
          '1': 'verified',
          '2': 'unverified',
          '3': 'unverified',
          '4': 'unverified',
        },
        dssi11MappingJson: null,
      }),
    ).toThrow()
  })
})
