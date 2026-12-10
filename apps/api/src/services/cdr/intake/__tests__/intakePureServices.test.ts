import { describe, expect, it } from 'vitest'
import { ARROW_PATIENT_INTAKE_SLUG, questionnaireSchema, type SunoFormDetails } from '@quiver/types'
import type { ParsedSunoIntakeSubmission } from '../../../../cdr/adapters/suno/sunoIntakeParser'
import { createIntakeDriftAccumulator, detectIntakeDrift } from '../intakeDriftDetector'
import { pairLinkedSnapshotRows } from '../cdrIntakeReadService'
import {
  evaluateIntakeDemographicDiscrepancies,
  evaluateIntakeDemographicDiscrepanciesWithRecordValues,
} from '../intakeDiscrepancyEvaluator'
import { proposeIntakeMapping } from '../intakeMappingProposer'
import { projectIntakeSubmission, type IntakeProjectionMapping } from '../intakeSnapshotProjector'
import {
  validateIntakeDriftEventWriteColumns,
  validateIntakeSnapshotWriteColumns,
} from '../intakeSnapshotWriteSchemas'
import { resolveVisitEndCutoff, selectSnapshotForVisit } from '../visitEndCutoff'

const SYNTHETIC_FORM: SunoFormDetails = {
  formId: 'syn_form_1',
  title: 'Synthetic Intake',
  questions: [
    { questionId: 'q_fn', label: 'First Name', fieldType: 'text', required: true, options: [] },
    { questionId: 'q_ln', label: 'Last Name', fieldType: 'text', required: true, options: [] },
    { questionId: 'q_email', label: 'Email', fieldType: 'email', required: false, options: [] },
    { questionId: 'q_dob', label: 'Date of Birth', fieldType: 'date', required: true, options: [] },
    {
      questionId: 'q_phone',
      label: 'Primary Phone',
      fieldType: 'phone',
      required: true,
      options: [],
    },
    { questionId: 'q_street', label: 'Street', fieldType: 'text', required: false, options: [] },
    { questionId: 'q_city', label: 'City', fieldType: 'text', required: false, options: [] },
    { questionId: 'q_state', label: 'State', fieldType: 'text', required: false, options: [] },
    { questionId: 'q_zip', label: 'ZIP', fieldType: 'text', required: false, options: [] },
    {
      questionId: 'q_hipaa',
      label: 'HIPAA Privacy Notice',
      fieldType: 'select',
      required: true,
      options: ['I Agree', 'I Decline'],
    },
    {
      questionId: 'q_signer',
      label: 'Signer Name',
      fieldType: 'text',
      required: false,
      options: [],
    },
    {
      questionId: 'q_extra',
      label: 'Favorite Hobby',
      fieldType: 'text',
      required: false,
      options: [],
    },
  ],
}

const SYNTHETIC_MAPPING: IntakeProjectionMapping = {
  definitionSlug: ARROW_PATIENT_INTAKE_SLUG,
  definitionVersion: 1,
  sourceSchemaJson: SYNTHETIC_FORM,
  headerRolesJson: {
    submittedNameQuestionIds: ['q_fn', 'q_ln'],
    submittedEmailQuestionId: 'q_email',
    ignoredPracticeQuestionIds: [],
  },
  conceptMappingsJson: [
    {
      kind: 'composite',
      conceptKey: 'full_name',
      sourceQuestionIds: ['q_fn', 'q_ln'],
      combiner: 'join_space',
      verificationState: 'verified',
    },
    {
      kind: 'single',
      conceptKey: 'email',
      sourceQuestionId: 'q_email',
      verificationState: 'verified',
      valueTransform: 'text',
    },
    {
      kind: 'single',
      conceptKey: 'dob',
      sourceQuestionId: 'q_dob',
      verificationState: 'verified',
      valueTransform: 'date',
    },
    {
      kind: 'single',
      conceptKey: 'phone.number',
      sourceQuestionId: 'q_phone',
      verificationState: 'verified',
      valueTransform: 'text',
    },
    {
      kind: 'composite',
      conceptKey: 'address',
      sourceQuestionIds: ['q_street', 'q_city', 'q_state', 'q_zip'],
      combiner: 'address_us',
      verificationState: 'verified',
    },
  ],
  consentMappingsJson: [
    {
      consentKey: 'npp_receipt',
      sourceQuestionId: 'q_hipaa',
      signerQuestionId: 'q_signer',
      proxyRelationshipQuestionId: null,
      signedDateQuestionId: null,
      wordingText: 'HIPAA acknowledgement text',
      agreedValues: ['i agree'],
      declinedValues: ['i decline'],
    },
  ],
  sectionVerificationJson: {
    '1': 'verified',
    '2': 'unverified',
    '3': 'unverified',
    '4': 'unverified',
  },
  dssi11MappingJson: null,
}

describe('QVR-221 pure intake services', () => {
  it('projects synthetic form answers, composites, consents, unmapped, and completeness (AC1)', () => {
    const submission: ParsedSunoIntakeSubmission = {
      sunoSubmissionId: 'sub-1',
      sunoFormId: 'syn_form_1',
      sunoPatientId: 'pat-1',
      sunoAppointmentId: 'apt-1',
      originalSubmittedAt: new Date('2026-11-10T14:00:00.000Z'),
      updatedAt: new Date('2026-11-10T14:00:00.000Z'),
      answers: [
        { questionId: 'q_fn', label: 'First Name', rawValue: 'Taylor' },
        { questionId: 'q_ln', label: 'Last Name', rawValue: 'Sample' },
        { questionId: 'q_email', label: 'Email', rawValue: 'taylor@example.test' },
        { questionId: 'q_dob', label: 'Date of Birth', rawValue: '1975-06-15' },
        { questionId: 'q_phone', label: 'Primary Phone', rawValue: '555-010-2000' },
        { questionId: 'q_street', label: 'Street', rawValue: '100 Main St' },
        { questionId: 'q_city', label: 'City', rawValue: 'Madison' },
        { questionId: 'q_state', label: 'State', rawValue: 'WI' },
        { questionId: 'q_zip', label: 'ZIP', rawValue: '53703' },
        { questionId: 'q_hipaa', label: 'HIPAA Privacy Notice', rawValue: 'I Agree' },
        { questionId: 'q_signer', label: 'Signer Name', rawValue: 'Taylor Sample' },
        { questionId: 'q_extra', label: 'Favorite Hobby', rawValue: 'Gardening' },
      ],
    }

    const projected = projectIntakeSubmission({ submission, mapping: SYNTHETIC_MAPPING })
    expect(projected.submittedName).toBe('Taylor Sample')
    expect(projected.submittedEmail).toBe('taylor@example.test')
    expect(projected.answersJson).toEqual({
      full_name: 'Taylor Sample',
      email: 'taylor@example.test',
      dob: '1975-06-15',
      'phone.number': '555-010-2000',
      address: '100 Main St, Madison, WI 53703',
    })
    expect(projected.importedConsentsJson).toEqual([
      {
        consentKey: 'npp_receipt',
        status: 'agreed',
        effectiveDecision: 'agreed',
        optedOutByDefault: false,
        signerName: 'Taylor Sample',
        proxyRelationship: null,
        signedDate: '2026-11-10T14:00:00.000Z',
        source: 'suno',
        sourceFormId: 'syn_form_1',
        wordingText: 'HIPAA acknowledgement text',
      },
    ])
    expect(projected.unmappedAnswersJson).toEqual([
      { sourceKey: 'q_extra', sourceLabel: 'Favorite Hobby', rawValue: 'Gardening' },
    ])
    expect(projected.dssi11Json).toEqual({ status: 'unavailable', reason: 'unverified_mapping' })
    expect(projected.completenessJson.status).toBe('incomplete')
    expect(projected.canonicalAnswersSha256).toHaveLength(64)
  })

  it('produces raw-answer digest sensitive to consent-only and header-only edits, and invariant to mapping changes (BH221C-1)', () => {
    const baseSub: ParsedSunoIntakeSubmission = {
      sunoSubmissionId: 'sub-raw-1',
      sunoFormId: 'syn_form_1',
      sunoPatientId: 'pat-1',
      sunoAppointmentId: null,
      originalSubmittedAt: new Date('2026-11-10T14:00:00.000Z'),
      updatedAt: new Date('2026-11-10T14:00:00.000Z'),
      answers: [
        { questionId: 'q_fn', label: 'First Name', rawValue: 'Taylor' },
        { questionId: 'q_ln', label: 'Last Name', rawValue: 'Sample' },
        { questionId: 'q_email', label: 'Email', rawValue: 'taylor@example.test' },
        { questionId: 'q_dob', label: 'Date of Birth', rawValue: '1975-06-15' },
        { questionId: 'q_hipaa', label: 'HIPAA Privacy Notice', rawValue: 'I Agree' },
        { questionId: 'q_extra', label: 'Favorite Hobby', rawValue: 'Gardening' },
      ],
    }

    const pBase = projectIntakeSubmission({ submission: baseSub, mapping: SYNTHETIC_MAPPING })

    // Consent-only change (mapped answersJson is identical, raw consent changed) -> different digest
    const pConsentChanged = projectIntakeSubmission({
      submission: {
        ...baseSub,
        answers: baseSub.answers.map((a) =>
          a.questionId === 'q_hipaa' ? { ...a, rawValue: 'I Decline' } : a,
        ),
      },
      mapping: SYNTHETIC_MAPPING,
    })
    expect(pConsentChanged.answersJson).toEqual(pBase.answersJson)
    expect(pConsentChanged.canonicalAnswersSha256).not.toBe(pBase.canonicalAnswersSha256)

    // Header-only change (even when header field is NOT mapped to answersJson) -> different digest
    const headerOnlyMapping: IntakeProjectionMapping = {
      ...SYNTHETIC_MAPPING,
      conceptMappingsJson: SYNTHETIC_MAPPING.conceptMappingsJson.filter(
        (r) => r.conceptKey !== 'email',
      ),
    }
    const pHeader1 = projectIntakeSubmission({ submission: baseSub, mapping: headerOnlyMapping })
    const pHeader2 = projectIntakeSubmission({
      submission: {
        ...baseSub,
        answers: baseSub.answers.map((a) =>
          a.questionId === 'q_email' ? { ...a, rawValue: 'taylor.fixed@example.test' } : a,
        ),
      },
      mapping: headerOnlyMapping,
    })
    expect(pHeader2.answersJson).toEqual(pHeader1.answersJson)
    expect(pHeader2.canonicalAnswersSha256).not.toBe(pHeader1.canonicalAnswersSha256)

    // Same raw submission projected under a DIFFERENT mapping version -> IDENTICAL digest
    expect(pHeader1.canonicalAnswersSha256).toBe(pBase.canonicalAnswersSha256)
  })

  it('moves answers that fail template schema validation or type coercion into unmappedAnswersJson instead of dropping them (BH221C-2, Bob B3)', () => {
    const templateSchema = questionnaireSchema.parse({
      schemaVersion: 1,
      sections: [{ id: 'sec_1', title: 'Identity', order: 1 }],
      questions: [
        {
          id: 'dob',
          sectionId: 'sec_1',
          order: 1,
          type: 'date',
          prompt: 'Date of Birth',
          required: true,
        },
        {
          id: 'full_name',
          sectionId: 'sec_1',
          order: 2,
          type: 'free_text',
          prompt: 'Full Name',
          required: true,
        },
      ],
    })

    const mappingWithNumeric: IntakeProjectionMapping = {
      ...SYNTHETIC_MAPPING,
      conceptMappingsJson: [
        ...SYNTHETIC_MAPPING.conceptMappingsJson,
        {
          kind: 'single',
          conceptKey: 'hearing_aid_age_years',
          sourceQuestionId: 'q_extra',
          verificationState: 'unverified',
          valueTransform: 'number',
        },
      ],
    }

    const submission: ParsedSunoIntakeSubmission = {
      sunoSubmissionId: 'sub-invalid-typed',
      sunoFormId: 'syn_form_1',
      sunoPatientId: 'pat-1',
      sunoAppointmentId: null,
      originalSubmittedAt: new Date('2026-11-10T14:00:00.000Z'),
      updatedAt: new Date('2026-11-10T14:00:00.000Z'),
      answers: [
        { questionId: 'q_fn', label: 'First Name', rawValue: 'Taylor' },
        { questionId: 'q_ln', label: 'Last Name', rawValue: 'Sample' },
        { questionId: 'q_dob', label: 'Date of Birth', rawValue: 'not-a-date' },
        { questionId: 'q_extra', label: 'Aid Age', rawValue: 'about three years' },
      ],
    }

    const projected = projectIntakeSubmission({
      submission,
      mapping: mappingWithNumeric,
      templateSchema,
    })

    // Invalid date removed from answersJson AND preserved in unmappedAnswersJson with schema note
    expect(projected.answersJson.dob).toBeUndefined()
    expect(projected.answersJson.hearing_aid_age_years).toBeUndefined()
    expect(projected.answersJson.full_name).toBe('Taylor Sample')
    expect(projected.unmappedAnswersJson).toEqual(
      expect.arrayContaining([
        {
          sourceKey: 'q_dob',
          sourceLabel: 'Date of Birth (invalid for schema)',
          rawValue: 'not-a-date',
        },
        {
          sourceKey: 'q_extra',
          sourceLabel: 'Favorite Hobby (invalid for schema)',
          rawValue: 'about three years',
        },
      ]),
    )
  })

  it('streams drift detection with createIntakeDriftAccumulator matching detectIntakeDrift (Bob SF1)', () => {
    const submissions: ParsedSunoIntakeSubmission[] = [
      {
        sunoSubmissionId: 'sub-s1',
        sunoFormId: 'syn_form_1',
        sunoPatientId: 'pat-1',
        sunoAppointmentId: null,
        originalSubmittedAt: new Date('2026-11-10T14:00:00.000Z'),
        updatedAt: new Date('2026-11-10T14:00:00.000Z'),
        answers: [
          { questionId: 'q_fn', label: null, rawValue: 'Alex' },
          { questionId: 'q_unknown_1', label: null, rawValue: 'secret' },
        ],
      },
      {
        sunoSubmissionId: 'sub-s2',
        sunoFormId: 'syn_form_1',
        sunoPatientId: 'pat-2',
        sunoAppointmentId: null,
        originalSubmittedAt: new Date('2026-11-10T15:00:00.000Z'),
        updatedAt: new Date('2026-11-10T15:00:00.000Z'),
        answers: [
          { questionId: 'q_fn', label: null, rawValue: 'Sam' },
          { questionId: 'q_ln', label: null, rawValue: 'Sample' },
          { questionId: 'q_dob', label: null, rawValue: '1980-01-01' },
          { questionId: 'q_phone', label: null, rawValue: '555-010-1000' },
          { questionId: 'q_hipaa', label: null, rawValue: 'I Agree' },
        ],
      },
    ]

    const acc = createIntakeDriftAccumulator(SYNTHETIC_MAPPING)
    for (const s of submissions) acc.recordSubmission(s)
    expect(acc.finalize()).toEqual(detectIntakeDrift({ mapping: SYNTHETIC_MAPPING, submissions }))
  })

  it('proposes mappings purely from labels/types with zero hardcoded form IDs', () => {
    const proposed = proposeIntakeMapping(SYNTHETIC_FORM)
    expect(proposed.headerRoles.submittedNameQuestionIds).toEqual(['q_fn', 'q_ln'])
    expect(proposed.headerRoles.submittedEmailQuestionId).toBe('q_email')
    expect(proposed.conceptMappings.map((r) => r.conceptKey)).toContain('full_name')
    expect(proposed.consentMappings.map((r) => r.consentKey)).toContain('npp_receipt')
    expect(proposed.sectionVerification).toEqual({
      '1': 'unverified',
      '2': 'unverified',
      '3': 'unverified',
      '4': 'unverified',
    })
  })

  it('detects unknown, missing-required, and changed-option question IDs with zero PHI', () => {
    const summary = detectIntakeDrift({
      mapping: SYNTHETIC_MAPPING,
      submissions: [
        {
          sunoSubmissionId: 'sub-drift',
          sunoFormId: 'syn_form_1',
          sunoPatientId: 'pat-1',
          sunoAppointmentId: null,
          originalSubmittedAt: new Date('2026-11-10T14:00:00.000Z'),
          updatedAt: new Date('2026-11-10T14:00:00.000Z'),
          answers: [
            { questionId: 'q_fn', label: null, rawValue: 'Taylor' },
            { questionId: 'q_hipaa', label: null, rawValue: 'Unexpected Option Value' },
            { questionId: 'q_new_field', label: null, rawValue: 'Secret patient note' },
          ],
        },
      ],
    })

    expect(summary.hasDrift).toBe(true)
    expect(summary.unknownQuestionIds).toEqual(['q_new_field'])
    expect(summary.changedOptionQuestionIds).toEqual(['q_hipaa'])
    expect(summary.missingQuestionIds).toContain('q_ln')
    expect(JSON.stringify(summary)).not.toContain('Secret patient note')
    expect(JSON.stringify(summary)).not.toContain('Unexpected Option Value')
  })

  it('enforces strict BH221P-2 write schemas rejecting unknown keys and free text', () => {
    expect(() =>
      validateIntakeDriftEventWriteColumns({
        unknownQuestionIdsJson: ['not a valid id with spaces'],
        missingQuestionIdsJson: [],
        changedOptionQuestionIdsJson: [],
      }),
    ).toThrow()

    expect(() =>
      validateIntakeSnapshotWriteColumns({
        sectionVerificationJson: {
          '1': 'verified',
          '2': 'verified',
          '3': 'verified',
          '4': 'verified',
          extra: 'bad',
        },
        conceptVerificationJson: {},
        completenessJson: { status: 'complete', missingRequired: [] },
        dssi11Json: { status: 'unavailable', reason: 'unverified_mapping' },
        importedConsentsJson: [],
        unmappedAnswersJson: [],
      }),
    ).toThrow()
  })

  it('computes live demographic discrepancies without duplicating PHI values (FLO221P-3)', () => {
    const flags = evaluateIntakeDemographicDiscrepancies(
      {
        full_name: 'Taylor Sample',
        dob: '1975-06-15',
        'phone.number': '(555) 010-9999',
        email: 'taylor@example.test',
      },
      {
        givenName: 'Taylor',
        familyName: 'Sample',
        preferredName: null,
        displayFullName: null,
        dateOfBirth: '1975-06-15',
        phone: '15550102000',
        email: null,
        addressLine1: '100 Main St',
        addressLine2: null,
        city: 'Madison',
        state: 'WI',
        postalCode: '53703',
      },
    )
    expect(flags).toEqual([
      { conceptKey: 'phone.number', flag: 'differs_from_cdr' },
      { conceptKey: 'email', flag: 'missing_in_cdr' },
      { conceptKey: 'address', flag: 'missing_in_intake' },
    ])
  })

  it('resolves visit-end cutoff (including clinic TZ end-of-day) and selects visit snapshots (FLO221P-4)', () => {
    const ended = new Date('2026-11-10T16:30:00.000Z')
    expect(
      resolveVisitEndCutoff(
        {
          endedAt: ended,
          scheduledEndAt: null,
          startedAt: null,
          scheduledAt: null,
          visitAnchorAt: null,
        },
        'America/Chicago',
      ),
    ).toEqual(ended)

    // No endedAt/scheduledEndAt -> end of local calendar day 23:59:59.999 in America/Chicago (CST = UTC-6)
    const fallbackCutoff = resolveVisitEndCutoff(
      {
        endedAt: null,
        scheduledEndAt: null,
        startedAt: null,
        scheduledAt: new Date('2026-11-10T15:00:00.000Z'),
        visitAnchorAt: null,
      },
      'America/Chicago',
    )
    expect(fallbackCutoff?.toISOString()).toBe('2026-11-11T05:59:59.999Z')

    // Explicit visit link revised AFTER cutoff falls back to v1 of the linked submission
    const picked = selectSnapshotForVisit({
      visitId: '10',
      cutoff: new Date('2026-11-10T17:00:00.000Z'),
      snapshots: [
        {
          id: '1',
          sunoSubmissionId: 'sub-a',
          snapshotVersion: 1,
          submittedAt: new Date('2026-11-10T18:00:00.000Z'),
          visitId: '10',
        },
        {
          id: '2',
          sunoSubmissionId: 'sub-a',
          snapshotVersion: 2,
          submittedAt: new Date('2026-11-12T10:00:00.000Z'),
          visitId: '10',
        },
      ],
    })
    expect(picked?.id).toBe('1')
  })

  it('pairs linked snapshots strictly by snapshot id and fails when mapping version is missing (Bob SF3)', () => {
    const snapA = { id: '201', slug: 'snapa1111111111111111111' } as never
    const snapB = { id: '202', slug: 'snapb2222222222222222222' } as never

    // Reversed raw row order + duplicate raw row still pairs strictly by snapshot id
    const paired = pairLinkedSnapshotRows(
      [snapA, snapB],
      [
        {
          snapshot_id_key: '202',
          mv_version_number: 4,
          link_visit_id: '88',
          visit_slug: 'visitb222222222222222222',
        },
        {
          snapshot_id_key: '201',
          mv_version_number: 2,
          link_visit_id: null,
          visit_slug: null,
        },
      ],
    )
    expect(paired[0]).toEqual({
      snapshot: snapA,
      mappingVersionNumber: 2,
      visitId: null,
      visitSlug: null,
    })
    expect(paired[1]).toEqual({
      snapshot: snapB,
      mappingVersionNumber: 4,
      visitId: '88',
      visitSlug: 'visitb222222222222222222',
    })

    // Standard TypeORM `s_id` alias (no custom snapshot_id_key override) pairs cleanly
    const pairedByDefaultAlias = pairLinkedSnapshotRows(
      [snapA],
      [{ s_id: '201', mv_version_number: 3, link_visit_id: null, visit_slug: null }],
    )
    expect(pairedByDefaultAlias[0]?.mappingVersionNumber).toBe(3)

    // Missing mapping version fails loudly rather than silently returning 1
    expect(() =>
      pairLinkedSnapshotRows([snapA], [{ s_id: '201', mv_version_number: null }]),
    ).toThrow(/Missing mapping version/)
  })

  it('QVR-222 AC 2 & Bob item 7: returns matching recordValues from the same evaluator and treats punctuation-only phone as null', () => {
    const patient = {
      givenName: 'Pat',
      familyName: 'Example',
      preferredName: null,
      displayFullName: 'Pat Example',
      dateOfBirth: '1970-04-12',
      email: 'pat@example.test',
      phone: '---',
      addressLine1: '100 Main St',
      addressLine2: null,
      city: 'Austin',
      state: 'TX',
      postalCode: '78701',
    }
    const { discrepancies, recordValues } = evaluateIntakeDemographicDiscrepanciesWithRecordValues(
      {
        full_name: 'Pat Example',
        preferred_name: 'Patty',
        dob: '1970-04-12',
        'phone.number': '(   ) - ',
        email: 'newpat@example.test',
        address: '100 Main St, Austin, TX 78701',
      },
      patient,
    )
    expect(discrepancies).toEqual([
      { conceptKey: 'preferred_name', flag: 'missing_in_cdr' },
      { conceptKey: 'email', flag: 'differs_from_cdr' },
    ])
    // Punctuation-only phone normalizes to null on both sides -> no row, no record value.
    // Non-discrepant fields (full_name, dob, address) are omitted (minimum necessary PHI).
    expect(recordValues).toEqual({
      preferred_name: null,
      email: 'pat@example.test',
    })
  })
})
