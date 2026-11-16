import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { questionnaireSchema } from '../../questionnaires.js'
import {
  answerSchema,
  definitionIssues,
  formatAnswer,
  isEmpty,
  isSignatureQuestion,
  prune,
  scoringIssue,
} from '../itemTypes/signature.js'
import {
  canSignRestrictedConsent,
  isRestrictedConsentType,
  nfcValue,
  proxySatisfiesMinor,
  signatureSchemaIssues,
  signerHashCanonical,
} from '../signatureRules.js'
import { CanonicalJsonError, canonicalJsonString, canonicalizeJson } from '../canonicalJson.js'
import {
  isUnder18,
  signatureAgeReferenceDate,
  signatureAnswersCanonical,
  signatureRequiresPhiIssue,
} from '../signatureRules.js'

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

const base = {
  schemaVersion: 1 as const,
  sections: [{ id: 'main', title: 'Main', order: 0 }],
}

describe('canonicalizeJson', () => {
  it('matches the RFC 8785 number vector and sorts keys by UTF-16', () => {
    expect(
      canonicalizeJson({
        numbers: JSON.parse('[333333333.33333329,1e30,4.5,0.002,1e-27]') as number[],
        string: '€$\u000f\nA\'B"\\"/',
        literals: [null, true, false],
      }),
    ).toBe(
      '{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],"string":"€$\\u000f\\nA\'B\\"\\\\\\"/"}',
    )
  })

  it('rejects non-finite numbers and serializes -0 as 0', () => {
    expect(() => canonicalizeJson(Number.NaN)).toThrow(CanonicalJsonError)
    expect(() => canonicalizeJson(Number.POSITIVE_INFINITY)).toThrow(CanonicalJsonError)
    expect(canonicalizeJson(-0)).toBe('0')
    expect(canonicalizeJson(1.0)).toBe(canonicalizeJson(1))
  })

  it('keeps array order, keeps null, and omits an absent key', () => {
    expect(canonicalizeJson([2, 1])).toBe('[2,1]')
    expect(canonicalizeJson({ b: null })).toBe('{"b":null}')
    expect(canonicalizeJson({ b: null, a: undefined })).toBe('{"b":null}')
  })

  it('sorts a prefix key before the longer key and rejects values that are not JSON', () => {
    expect(canonicalizeJson({ ab: 1, a: 2 })).toBe('{"a":2,"ab":1}')
    expect(canonicalJsonString('\b\f\r\t')).toBe('"\\b\\f\\r\\t"')
    expect(() => canonicalizeJson(undefined)).toThrow(CanonicalJsonError)
    expect(() => canonicalizeJson(1n)).toThrow(CanonicalJsonError)
  })

  it('normalizes strings to NFC', () => {
    const composed = canonicalizeJson('é')
    const decomposed = canonicalizeJson('e\u0301')
    expect(composed).toBe(decomposed)
  })

  it('sorts keys after NFC and rejects a lone surrogate', () => {
    expect(canonicalizeJson({ 'e\u0301': 1, f: 2 })).toBe('{"f":2,"é":1}')
    expect(() => canonicalizeJson(new Date('2026-01-01'))).toThrow(CanonicalJsonError)
    expect(() => canonicalizeJson(new Map())).toThrow(CanonicalJsonError)
    expect(() => canonicalizeJson({ '\u00e9': 1, 'e\u0301': 2 })).toThrow(CanonicalJsonError)
    expect(() => canonicalizeJson('\uD800')).toThrow(CanonicalJsonError)
    expect(() => canonicalizeJson('\uDC00')).toThrow(CanonicalJsonError)
  })
})

describe('signature answers hash', () => {
  const payload = {
    answers: { legal_name: 'Ada Lovelace', sign: { accepted: true }, note: null },
    questionnaireVersionId: 3,
    consents: [
      { documentKey: 'treatment', versionId: 2, contentHash: 'aa' },
      { documentKey: 'benefits', versionId: 1, contentHash: 'bb' },
    ],
  }

  it('sorts consents, drops prefill and timestamps, and pins the golden hash', () => {
    const canonical = signatureAnswersCanonical(payload)
    expect(canonical).not.toContain('prefill')
    expect(canonical).not.toContain('attestedAt')
    expect(canonical.indexOf('benefits')).toBeLessThan(canonical.indexOf('treatment'))
    expect(sha256(canonical)).toBe(
      'd9e33996da1438052b668aece1ef1bac78ef9ef2f0f484157a28d585e6ded6e0',
    )
  })
})

describe('signature age', () => {
  it('requires a proxy the day before the 18th birthday and not on the birthday', () => {
    expect(isUnder18('2008-03-13', '2026-03-12')).toBe(true)
    expect(isUnder18('2008-03-13', '2026-03-13')).toBe(false)
  })

  it('observes a Feb 29 birthday on March 1 in a non-leap year', () => {
    expect(isUnder18('2008-02-29', '2026-02-28')).toBe(true)
    expect(isUnder18('2008-02-29', '2026-03-01')).toBe(false)
  })

  it('uses the UTC date minus one day, so a US evening before the birthday still requires a proxy', () => {
    const eveningBefore = new Date('2026-03-13T02:00:00.000Z')
    expect(signatureAgeReferenceDate(eveningBefore)).toBe('2026-03-12')
    expect(isUnder18('2008-03-13', signatureAgeReferenceDate(eveningBefore))).toBe(true)
  })
})

describe('signature answer', () => {
  const def = {
    id: 'sign',
    type: 'signature' as const,
    prompt: 'Sign',
    required: true,
    sectionId: 'main',
    order: 1,
    namePath: 'legal_name' as const,
    documentKeys: ['treatment'],
  }

  it('stores acceptance only and refuses a score', () => {
    expect(isEmpty(def, { typedName: 'Ada', accepted: false, proxy: null })).toBe(true)
    expect(isEmpty(def, { typedName: '', accepted: true, proxy: null })).toBe(false)
    expect(prune(def, { typedName: 'Ada', accepted: true, proxy: null })).toEqual({
      accepted: true,
    })
    expect(
      prune(def, { typedName: 'Ada', accepted: false, proxy: { relationship: 'other' } }),
    ).toEqual({ accepted: false })
    expect(formatAnswer(def, { accepted: true })).toBe('Signed')
    expect(formatAnswer(def, null)).toBe('')
    expect(prune(def, null)).toBeNull()
    expect(isSignatureQuestion(def)).toBe(true)
    expect(isSignatureQuestion({ type: 'free_text' })).toBe(false)
    const marked = answerSchema(def).safeParse({
      typedName: 'Ada <script>',
      accepted: true,
      proxy: null,
    })
    expect(marked.success).toBe(false)
    const selfSign = answerSchema(def).safeParse({ typedName: 'Ada', accepted: true })
    expect(selfSign.success).toBe(true)
    const blankAuthority = answerSchema(def).safeParse({
      typedName: 'Ada',
      accepted: true,
      proxy: { relationship: 'caregiver', authority: 'healthcare_poa', authorityDescription: '  ' },
    })
    expect(blankAuthority.success).toBe(false)
    expect(
      answerSchema(def).safeParse({ typedName: '123', accepted: true, proxy: null }).success,
    ).toBe(false)
    expect(
      answerSchema(def).safeParse({
        typedName: 'Ada',
        accepted: true,
        proxy: { relationship: null, authority: null, authorityDescription: '' },
      }).success,
    ).toBe(false)
    expect(
      answerSchema(def).safeParse({
        typedName: 'Ada',
        accepted: true,
        proxy: { relationship: 'caregiver', authority: null, authorityDescription: '123' },
      }).success,
    ).toBe(false)
    expect(scoringIssue(def)).toBe('signature questions are not scored')
    expect(definitionIssues({ ...def, documentKeys: ['treatment', 'treatment'] })).toEqual([
      'duplicate document key',
    ])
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
      proxySatisfiesMinor({
        relationship: 'parent_guardian',
        authority: null,
        authorityDescription: '',
      }),
    ).toBe(true)
  })
})

describe('signature schema', () => {
  it('refuses a signature on a non-PHI definition and a name that is not earlier text', () => {
    expect(signatureRequiresPhiIssue([{ type: 'signature' }], false)).toBe(
      'A signature question requires a PHI form',
    )
    expect(signatureRequiresPhiIssue([{ type: 'signature' }], true)).toBeNull()
    expect(signatureRequiresPhiIssue([{ type: 'free_text' }], false)).toBeNull()
    const parsed = questionnaireSchema.safeParse({
      ...base,
      questions: [
        {
          id: 'sign',
          type: 'signature',
          prompt: 'Sign',
          sectionId: 'main',
          order: 0,
          namePath: 'sign',
          documentKeys: ['treatment'],
        },
      ],
    })
    expect(parsed.success).toBe(false)
  })

  it('accepts a signature that names an earlier free-text answer', () => {
    const parsed = questionnaireSchema.safeParse({
      ...base,
      questions: [
        {
          id: 'legal_name',
          type: 'free_text',
          prompt: 'Name',
          sectionId: 'main',
          order: 0,
        },
        {
          id: 'sign',
          type: 'signature',
          prompt: 'Sign',
          sectionId: 'main',
          order: 1,
          namePath: 'legal_name',
          documentKeys: ['treatment', 'roi_hipaa'],
        },
      ],
    })
    expect(parsed.success).toBe(true)
    expect(isUnder18('not-a-date', '2026-03-13')).toBeNull()
    expect(isUnder18('', '2026-03-13')).toBeNull()
    expect(
      signatureSchemaIssues([
        {
          id: 'legal_name',
          type: 'composite',
          order: 0,
          subFields: [{ id: 'given', type: 'free_text' }],
        },
        {
          id: 'sign',
          type: 'signature',
          order: 1,
          namePath: 'legal_name.given',
          documentKeys: ['treatment'],
        },
      ]),
    ).toEqual([])
    expect(
      signatureSchemaIssues([
        {
          id: 'sign',
          type: 'signature',
          order: 0,
          namePath: 'missing name',
          documentKeys: ['treatment', 'treatment'],
        },
      ]),
    ).toEqual(['duplicate document key', 'signature name must be an earlier text answer'])
    expect(
      signatureSchemaIssues([
        {
          id: 'block',
          type: 'composite',
          order: 0,
          subFields: [{ id: 'count', type: 'numeric' }],
        },
        {
          id: 'sign',
          type: 'signature',
          order: 1,
          namePath: 'block.count',
          documentKeys: ['treatment'],
        },
      ]),
    ).toEqual(['signature name must be an earlier text answer'])
    const hashed = signerHashCanonical({
      ageReferenceDate: null,
      attestedAt: '2026-11-13T00:00:00.000Z',
      authority: null,
      authorityDescription: 'e\u0301',
      grantId: 4,
      isKiosk: false,
      isProxy: false,
      kind: 'ack',
      nameEdited: false,
      relationship: null,
      statementVersion: '1',
      typedName: null,
      verificationMethod: 'unverified',
      verifiedAt: null,
    })
    expect(hashed).toContain('é')
    expect(nfcValue({ note: ['e\u0301'], extra: undefined })).toEqual({
      note: ['é'],
      extra: undefined,
    })
    expect(isRestrictedConsentType('roi_hipaa')).toBe(true)
    expect(isRestrictedConsentType('treatment')).toBe(false)
    expect(proxySatisfiesMinor(null)).toBe(false)
    expect(
      canSignRestrictedConsent({
        relationship: 'parent_guardian',
        authority: null,
        authorityDescription: '',
      }),
    ).toBe(true)
  })
})
