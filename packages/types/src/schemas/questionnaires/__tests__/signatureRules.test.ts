import { describe, expect, it } from 'vitest'
import { questionnaireSchema, validateQuestionnaireAnswers } from '../../questionnaires.js'
import {
  answerSchema,
  definitionIssues,
  formatAnswer,
  isEmpty,
  isSignatureQuestion,
  prune,
  scoringIssue,
  type SignatureQuestion,
} from '../itemTypes/signature.js'
import {
  canSignRestrictedConsent,
  isRestrictedConsentType,
  isUnder18,
  observedDate,
  proxySatisfiesMinor,
  signatureRequiresPhiIssue,
  signatureSchemaIssues,
} from '../signatureRules.js'

const sigQuestion: SignatureQuestion = {
  id: 'sig',
  type: 'signature',
  prompt: 'Sign',
  required: true,
  sectionId: 'main',
  order: 1,
  namePath: 'full_name',
  documentKeys: ['treatment', 'roi_hipaa'],
}

describe('signature item type and rules', () => {
  it('validates age boundaries including Feb 29 and invalid dates', () => {
    expect(observedDate('2008-02-29', 2026)).toBe('2026-03-01')
    expect(observedDate('2008-02-29', 2028)).toBe('2028-02-29')
    expect(isUnder18('2008-02-29', '2026-02-28')).toBe(true)
    expect(isUnder18('2008-02-29', '2026-03-01')).toBe(false)
    expect(isUnder18('2008-06-15', '2026-06-14')).toBe(true)
    expect(isUnder18('2008-06-15', '2026-06-15')).toBe(false)
    expect(isUnder18('not-a-date', '2026-06-15')).toBeNull()
    expect(isUnder18('2008-02-30', '2026-06-15')).toBeNull()
  })

  it('enforces proxy authority and minor rules', () => {
    expect(isRestrictedConsentType('roi_hipaa')).toBe(true)
    expect(isRestrictedConsentType('financial_agreement')).toBe(true)
    expect(isRestrictedConsentType('treatment')).toBe(false)

    expect(canSignRestrictedConsent(null)).toBe(true)
    expect(
      canSignRestrictedConsent({
        relationship: 'caregiver',
        authority: null,
        authorityDescription: '',
      }),
    ).toBe(false)
    expect(
      canSignRestrictedConsent({
        relationship: 'caregiver',
        authority: 'healthcare_poa',
        authorityDescription: 'POA on file',
      }),
    ).toBe(true)
    expect(
      canSignRestrictedConsent({
        relationship: 'parent_guardian',
        authority: null,
        authorityDescription: '',
      }),
    ).toBe(true)

    expect(proxySatisfiesMinor(null)).toBe(false)
    expect(
      proxySatisfiesMinor({
        relationship: 'caregiver',
        authority: 'healthcare_poa',
        authorityDescription: 'POA',
      }),
    ).toBe(false)
    expect(
      proxySatisfiesMinor({
        relationship: 'parent_guardian',
        authority: null,
        authorityDescription: '',
      }),
    ).toBe(true)
    expect(
      proxySatisfiesMinor({
        relationship: 'court_appointed_guardian',
        authority: null,
        authorityDescription: '',
      }),
    ).toBe(true)
  })

  it('validates schema placement, PHI requirement, and answer pruning', () => {
    expect(signatureRequiresPhiIssue([sigQuestion], true)).toBeNull()
    expect(signatureRequiresPhiIssue([sigQuestion], false)).toMatch(/PHI/)
    expect(signatureRequiresPhiIssue([{ type: 'free_text' }], false)).toBeNull()

    expect(definitionIssues(sigQuestion)).toEqual([])
    expect(definitionIssues({ ...sigQuestion, documentKeys: ['a', 'a'] })).toEqual([
      'duplicate document key',
    ])

    expect(
      signatureSchemaIssues([
        { id: 'full_name', type: 'free_text', order: 0 },
        { id: 'sig', type: 'signature', order: 1, namePath: 'full_name', documentKeys: ['a'] },
      ]),
    ).toEqual([])
    expect(
      signatureSchemaIssues([
        {
          id: 'patient',
          type: 'composite',
          order: 0,
          subFields: [{ id: 'name', type: 'free_text' }],
        },
        { id: 'sig', type: 'signature', order: 1, namePath: 'patient.name', documentKeys: ['a'] },
      ]),
    ).toEqual([])
    expect(
      signatureSchemaIssues([
        { id: 'sig', type: 'signature', order: 0, namePath: 'bad path!', documentKeys: ['a'] },
        { id: 'sig2', type: 'signature', order: 1, namePath: 'missing', documentKeys: ['a'] },
      ]),
    ).toEqual([
      'signature name must be an earlier text answer',
      'duplicate document key',
      'signature name must be an earlier text answer',
    ])

    expect(isSignatureQuestion(sigQuestion)).toBe(true)
    expect(scoringIssue(sigQuestion)).toMatch(/not scored/)
    expect(isEmpty(sigQuestion, null)).toBe(true)
    expect(isEmpty(sigQuestion, { accepted: false })).toBe(true)
    expect(isEmpty(sigQuestion, { accepted: true })).toBe(false)
    expect(formatAnswer(sigQuestion, { accepted: false })).toBe('')
    expect(formatAnswer(sigQuestion, { accepted: true })).toBe('Signed')
    expect(prune(sigQuestion, null)).toBeNull()
    expect(prune(sigQuestion, { typedName: 'Pat Lee', accepted: true, proxy: null })).toEqual({
      accepted: true,
    })

    const parsed = answerSchema(sigQuestion)
    expect(parsed.safeParse({ typedName: 'Pat Lee', accepted: true, proxy: null }).success).toBe(
      true,
    )
    expect(parsed.safeParse({ typedName: '<b>Pat</b>', accepted: true, proxy: null }).success).toBe(
      false,
    )
    expect(parsed.safeParse({ typedName: '1234', accepted: true, proxy: null }).success).toBe(false)
    expect(
      parsed.safeParse({
        typedName: 'Pat Lee',
        accepted: true,
        proxy: { relationship: null, authority: null, authorityDescription: '' },
      }).success,
    ).toBe(false)
    expect(
      parsed.safeParse({
        typedName: 'Pat Lee',
        accepted: true,
        proxy: { relationship: 'caregiver', authority: 'healthcare_poa', authorityDescription: '' },
      }).success,
    ).toBe(false)
    expect(
      parsed.safeParse({
        typedName: 'Pat Lee',
        accepted: true,
        proxy: {
          relationship: 'caregiver',
          authority: 'healthcare_poa',
          authorityDescription: '123',
        },
      }).success,
    ).toBe(false)

    const schema = questionnaireSchema.parse({
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [
        {
          id: 'full_name',
          type: 'free_text',
          prompt: 'Full name',
          required: true,
          sectionId: 'main',
          order: 0,
        },
        sigQuestion,
      ],
    })
    const result = validateQuestionnaireAnswers(schema, {
      full_name: 'Pat Lee',
      sig: { typedName: 'Pat Lee', accepted: true, proxy: null },
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.answers.sig).toEqual({ accepted: true })
    }
  })
})
