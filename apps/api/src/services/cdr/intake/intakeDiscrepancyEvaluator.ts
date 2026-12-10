import type {
  IntakeDemographicDiscrepancyConceptKey,
  IntakeDiscrepancy,
  IntakeDiscrepancyFlag,
  IntakeDiscrepancyRecordValues,
} from '@quiver/types'

export type PatientDemographicsForDiscrepancy = {
  readonly givenName: string | null
  readonly familyName: string | null
  readonly preferredName: string | null
  readonly displayFullName: string | null
  readonly dateOfBirth: string | null
  readonly email: string | null
  readonly phone: string | null
  readonly addressLine1: string | null
  readonly addressLine2: string | null
  readonly city: string | null
  readonly state: string | null
  readonly postalCode: string | null
}

export type IntakeDemographicEvaluationResult = {
  readonly discrepancies: IntakeDiscrepancy[]
  readonly recordValues: IntakeDiscrepancyRecordValues
}

function trimNonEmpty(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().replace(/\s+/g, ' ')
  return trimmed.length > 0 ? trimmed : null
}

function normalizeText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().replace(/\s+/g, ' ')
  return trimmed.length > 0 ? trimmed.toLowerCase() : null
}

function normalizePhone(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const digits = value.replace(/\D/g, '')
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1)
  return digits.length > 0 ? digits : null
}

function normalizeDate(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed)
  return iso != null ? iso[1] : trimmed.toLowerCase()
}

function buildCdrFullNameDisplay(patient: PatientDemographicsForDiscrepancy): string | null {
  const parts = [patient.givenName, patient.familyName]
    .map((p) => (p != null ? p.trim() : ''))
    .filter((p) => p.length > 0)
  if (parts.length > 0) return parts.join(' ')
  return trimNonEmpty(patient.displayFullName)
}

function buildCdrAddressDisplay(patient: PatientDemographicsForDiscrepancy): string | null {
  const parts = [
    patient.addressLine1,
    patient.addressLine2,
    patient.city,
    patient.state,
    patient.postalCode,
  ]
    .map((p) => (p != null ? p.trim() : ''))
    .filter((p) => p.length > 0)
  return parts.length > 0 ? parts.join(', ') : null
}

function normalizeAddress(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const norm = value
    .replace(/[,.\s]+/g, ' ')
    .trim()
    .toLowerCase()
  return norm.length > 0 ? norm : null
}

function compareValues(
  intakeValue: string | null,
  cdrValue: string | null,
): IntakeDiscrepancyFlag | null {
  if (intakeValue == null && cdrValue == null) return null
  if (intakeValue != null && cdrValue == null) return 'missing_in_cdr'
  if (intakeValue == null && cdrValue != null) return 'missing_in_intake'
  return intakeValue === cdrValue ? null : 'differs_from_cdr'
}

/**
 * Single shared evaluator for live demographic discrepancies AND matching
 * Suno/CDR display record values (FLO221P-3, Bob item 7, QVR-222 AC 2 / AC 11).
 *
 * `recordValues` is populated ONLY for concepts that actually have a discrepancy
 * (minimum necessary PHI), and derives nullability from the exact same normalizer
 * that produced the flag (e.g., punctuation-only phone normalizes to null on both
 * sides and never emits a contradictory row).
 */
export function evaluateIntakeDemographicDiscrepanciesWithRecordValues(
  answers: Record<string, unknown>,
  patient: PatientDemographicsForDiscrepancy,
): IntakeDemographicEvaluationResult {
  const cdrFullNameDisplay = buildCdrFullNameDisplay(patient)
  const cdrAddressDisplay = buildCdrAddressDisplay(patient)
  const cdrPhoneNorm = normalizePhone(patient.phone)

  const checks: Array<{
    conceptKey: IntakeDemographicDiscrepancyConceptKey
    intake: string | null
    cdr: string | null
    cdrDisplay: string | null
  }> = [
    {
      conceptKey: 'full_name',
      intake: normalizeText(answers.full_name),
      cdr: normalizeText(cdrFullNameDisplay),
      cdrDisplay: cdrFullNameDisplay,
    },
    {
      conceptKey: 'preferred_name',
      intake: normalizeText(answers.preferred_name),
      cdr: normalizeText(patient.preferredName),
      cdrDisplay: trimNonEmpty(patient.preferredName),
    },
    {
      conceptKey: 'dob',
      intake: normalizeDate(answers.dob),
      cdr: normalizeDate(patient.dateOfBirth),
      cdrDisplay: normalizeDate(patient.dateOfBirth),
    },
    {
      conceptKey: 'phone.number',
      intake: normalizePhone(answers['phone.number']),
      cdr: cdrPhoneNorm,
      cdrDisplay: cdrPhoneNorm != null ? trimNonEmpty(patient.phone) : null,
    },
    {
      conceptKey: 'email',
      intake: normalizeText(answers.email),
      cdr: normalizeText(patient.email),
      cdrDisplay: trimNonEmpty(patient.email),
    },
    {
      conceptKey: 'address',
      intake: normalizeAddress(answers.address),
      cdr: normalizeAddress(cdrAddressDisplay),
      cdrDisplay: normalizeAddress(cdrAddressDisplay) != null ? cdrAddressDisplay : null,
    },
  ]

  const discrepancies: IntakeDiscrepancy[] = []
  const recordValues: Partial<Record<IntakeDemographicDiscrepancyConceptKey, string | null>> = {}
  for (const entry of checks) {
    const flag = compareValues(entry.intake, entry.cdr)
    if (flag != null) {
      discrepancies.push({ conceptKey: entry.conceptKey, flag })
      recordValues[entry.conceptKey] = entry.cdrDisplay
    }
  }
  return { discrepancies, recordValues }
}

/**
 * Compute live demographic discrepancies for the patient's latest snapshot
 * against live `cdr_patient` demographics (FLO221P-3, Bob item 7).
 *
 * Returns `{ conceptKey, flag }[]` only — never persists or duplicates PHI values.
 */
export function evaluateIntakeDemographicDiscrepancies(
  answers: Record<string, unknown>,
  patient: PatientDemographicsForDiscrepancy,
): IntakeDiscrepancy[] {
  return evaluateIntakeDemographicDiscrepanciesWithRecordValues(answers, patient).discrepancies
}
