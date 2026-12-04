import type { IntakeDiscrepancy, IntakeDiscrepancyFlag } from '@quiver/types'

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

function buildCdrFullName(patient: PatientDemographicsForDiscrepancy): string | null {
  const parts = [patient.givenName, patient.familyName]
    .map((p) => (p != null ? p.trim() : ''))
    .filter((p) => p.length > 0)
  if (parts.length > 0) return parts.join(' ').toLowerCase()
  return normalizeText(patient.displayFullName)
}

function buildCdrAddress(patient: PatientDemographicsForDiscrepancy): string | null {
  const line = [
    patient.addressLine1,
    patient.addressLine2,
    patient.city,
    patient.state,
    patient.postalCode,
  ]
    .map((p) => (p != null ? p.trim() : ''))
    .filter((p) => p.length > 0)
    .join(' ')
    .replace(/[,.\s]+/g, ' ')
    .trim()
    .toLowerCase()
  return line.length > 0 ? line : null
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
 * Compute live demographic discrepancies for the patient's latest snapshot
 * against live `cdr_patient` demographics (FLO221P-3, Bob item 7).
 *
 * Returns `{ conceptKey, flag }[]` only — never persists or duplicates PHI values.
 */
export function evaluateIntakeDemographicDiscrepancies(
  answers: Record<string, unknown>,
  patient: PatientDemographicsForDiscrepancy,
): IntakeDiscrepancy[] {
  const checks: Array<{ conceptKey: string; intake: string | null; cdr: string | null }> = [
    {
      conceptKey: 'full_name',
      intake: normalizeText(answers.full_name),
      cdr: buildCdrFullName(patient),
    },
    {
      conceptKey: 'preferred_name',
      intake: normalizeText(answers.preferred_name),
      cdr: normalizeText(patient.preferredName),
    },
    {
      conceptKey: 'dob',
      intake: normalizeDate(answers.dob),
      cdr: normalizeDate(patient.dateOfBirth),
    },
    {
      conceptKey: 'phone.number',
      intake: normalizePhone(answers['phone.number']),
      cdr: normalizePhone(patient.phone),
    },
    {
      conceptKey: 'email',
      intake: normalizeText(answers.email),
      cdr: normalizeText(patient.email),
    },
    {
      conceptKey: 'address',
      intake: normalizeAddress(answers.address),
      cdr: buildCdrAddress(patient),
    },
  ]

  const out: IntakeDiscrepancy[] = []
  for (const entry of checks) {
    const flag = compareValues(entry.intake, entry.cdr)
    if (flag != null) {
      out.push({ conceptKey: entry.conceptKey, flag })
    }
  }
  return out
}
