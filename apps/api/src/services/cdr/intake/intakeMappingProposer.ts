import {
  type IntakeConceptMappingRule,
  type IntakeConsentMappingRule,
  type IntakeDssi11Mapping,
  type IntakeHeaderRoles,
  type IntakeSectionVerification,
  type SunoFormDetails,
  type SunoFormQuestion,
} from '@quiver/types'

export type ProposedIntakeMapping = {
  readonly headerRoles: IntakeHeaderRoles
  readonly conceptMappings: IntakeConceptMappingRule[]
  readonly consentMappings: IntakeConsentMappingRule[]
  readonly sectionVerification: IntakeSectionVerification
  readonly dssi11Mapping: IntakeDssi11Mapping | null
}

function normalizedLabel(q: SunoFormQuestion): string {
  return q.label.trim().toLowerCase()
}

function findFirstMatch(
  questions: readonly SunoFormQuestion[],
  used: ReadonlySet<string>,
  predicate: (label: string, q: SunoFormQuestion) => boolean,
): SunoFormQuestion | null {
  for (const q of questions) {
    if (used.has(q.questionId)) continue
    if (predicate(normalizedLabel(q), q)) return q
  }
  return null
}

/**
 * Config-driven heuristic proposer for a Suno intake form (zero hardcoded
 * Waterloo Form 3063 IDs under content gate MQ2). Operators review and save
 * the resulting mapping explicitly.
 */
export function proposeIntakeMapping(formDetails: SunoFormDetails): ProposedIntakeMapping {
  const used = new Set<string>()
  const conceptMappings: IntakeConceptMappingRule[] = []
  const consentMappings: IntakeConsentMappingRule[] = []

  const firstNameQ = findFirstMatch(formDetails.questions, used, (l) => /\bfirst\s*name\b/.test(l))
  const lastNameQ = findFirstMatch(formDetails.questions, used, (l) => /\blast\s*name\b/.test(l))
  const fullNameQ =
    firstNameQ == null && lastNameQ == null
      ? findFirstMatch(formDetails.questions, used, (l) =>
          /\bfull\s*name\b|\bpatient\s*name\b/.test(l),
        )
      : null

  const submittedNameQuestionIds: string[] = []
  if (firstNameQ != null && lastNameQ != null) {
    used.add(firstNameQ.questionId)
    used.add(lastNameQ.questionId)
    submittedNameQuestionIds.push(firstNameQ.questionId, lastNameQ.questionId)
    conceptMappings.push({
      kind: 'composite',
      conceptKey: 'full_name',
      sourceQuestionIds: [firstNameQ.questionId, lastNameQ.questionId],
      combiner: 'join_space',
      verificationState: 'unverified',
    })
  } else if (fullNameQ != null) {
    used.add(fullNameQ.questionId)
    submittedNameQuestionIds.push(fullNameQ.questionId)
    conceptMappings.push({
      kind: 'single',
      conceptKey: 'full_name',
      sourceQuestionId: fullNameQ.questionId,
      verificationState: 'unverified',
      valueTransform: 'text',
    })
  }

  const emailQ = findFirstMatch(
    formDetails.questions,
    used,
    (l, q) => q.fieldType.toLowerCase() === 'email' || /\bemail\b/.test(l),
  )
  if (emailQ != null) {
    used.add(emailQ.questionId)
    conceptMappings.push({
      kind: 'single',
      conceptKey: 'email',
      sourceQuestionId: emailQ.questionId,
      verificationState: 'unverified',
      valueTransform: 'text',
    })
  }

  const dobQ = findFirstMatch(formDetails.questions, used, (l) =>
    /\bdate\s*of\s*birth\b|\bdob\b|\bbirth\s*date\b/.test(l),
  )
  if (dobQ != null) {
    used.add(dobQ.questionId)
    conceptMappings.push({
      kind: 'single',
      conceptKey: 'dob',
      sourceQuestionId: dobQ.questionId,
      verificationState: 'unverified',
      valueTransform: 'date',
    })
  }

  const phoneQ = findFirstMatch(
    formDetails.questions,
    used,
    (l, q) =>
      q.fieldType.toLowerCase() === 'phone' ||
      (/\bphone\b|\bmobile\b|\bcell\b/.test(l) && !/\bemergency\b/.test(l)),
  )
  if (phoneQ != null) {
    used.add(phoneQ.questionId)
    conceptMappings.push({
      kind: 'single',
      conceptKey: 'phone.number',
      sourceQuestionId: phoneQ.questionId,
      verificationState: 'unverified',
      valueTransform: 'text',
    })
  }

  const preferredNameQ = findFirstMatch(formDetails.questions, used, (l) =>
    /\bpreferred\s*name\b|\bnickname\b/.test(l),
  )
  if (preferredNameQ != null) {
    used.add(preferredNameQ.questionId)
    conceptMappings.push({
      kind: 'single',
      conceptKey: 'preferred_name',
      sourceQuestionId: preferredNameQ.questionId,
      verificationState: 'unverified',
      valueTransform: 'text',
    })
  }

  const hipaaQ = findFirstMatch(formDetails.questions, used, (l) => /\bhipaa\b|\bprivacy\b/.test(l))
  if (hipaaQ != null) {
    used.add(hipaaQ.questionId)
    consentMappings.push({
      consentKey: 'npp_receipt',
      sourceQuestionId: hipaaQ.questionId,
      signerQuestionId: null,
      proxyRelationshipQuestionId: null,
      signedDateQuestionId: null,
      wordingText: hipaaQ.label,
      agreedValues: ['yes', 'true', 'agreed', 'i agree'],
      declinedValues: ['no', 'false', 'declined', 'i decline'],
    })
  }

  const consentTreatQ = findFirstMatch(formDetails.questions, used, (l) =>
    /\bconsent\s+to\s+treat\b|\btreatment\s+consent\b|\bevaluation\b/.test(l),
  )
  if (consentTreatQ != null) {
    used.add(consentTreatQ.questionId)
    consentMappings.push({
      consentKey: 'evaluation_treatment',
      sourceQuestionId: consentTreatQ.questionId,
      signerQuestionId: null,
      proxyRelationshipQuestionId: null,
      signedDateQuestionId: null,
      wordingText: consentTreatQ.label,
      agreedValues: ['yes', 'true', 'agreed', 'i agree'],
      declinedValues: ['no', 'false', 'declined', 'i decline'],
    })
  }

  return {
    headerRoles: {
      submittedNameQuestionIds,
      submittedEmailQuestionId: emailQ?.questionId ?? null,
      ignoredPracticeQuestionIds: [],
    },
    conceptMappings,
    consentMappings,
    sectionVerification: {
      '1': 'unverified',
      '2': 'unverified',
      '3': 'unverified',
      '4': 'unverified',
    },
    dssi11Mapping: null,
  }
}
