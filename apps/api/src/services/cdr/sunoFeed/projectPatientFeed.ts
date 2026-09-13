import type { CdrPatient } from '../../../entities/CdrPatient'
import { parseSunoCsvDateToIso } from '../../../cdr/adapters/suno/sunoCsvValueParsers'
import { applyFeedEhrTimestamps } from '../../../cdr/adapters/suno/sunoEhrTimestamps'
import { cellAt, headerIndex, nonemptyCell, numIdCell, setIfPresent } from './csvRow'
import { projectDiscardedAtCell } from './discardedAtCell'

export function projectCdrPatientFromSunoFeedRow(
  headers: readonly string[],
  fields: readonly string[],
): Partial<CdrPatient> | { error: 'discarded_at' } {
  const index = headerIndex(headers)
  const out: Partial<CdrPatient> = {}
  setIfPresent(out, 'ehrId', numIdCell(fields, index, 'patient_id'))
  setIfPresent(out, 'givenName', nonemptyCell(fields, index, 'patient_first_name'))
  setIfPresent(out, 'familyName', nonemptyCell(fields, index, 'patient_last_name'))
  setIfPresent(out, 'displayFullName', nonemptyCell(fields, index, 'patient_full_name'))
  const dob = nonemptyCell(fields, index, 'patient_dob')
  if (dob != null) {
    const iso = parseSunoCsvDateToIso(dob)
    if (iso != null) out.dateOfBirth = iso
  }
  setIfPresent(out, 'email', nonemptyCell(fields, index, 'patient_email_address'))
  setIfPresent(out, 'phone', nonemptyCell(fields, index, 'patient_primary_phone'))
  setIfPresent(out, 'addressLine1', nonemptyCell(fields, index, 'patient_primary_address_street_1'))
  setIfPresent(out, 'addressLine2', nonemptyCell(fields, index, 'patient_primary_address_street_2'))
  setIfPresent(out, 'city', nonemptyCell(fields, index, 'patient_primary_address_city'))
  setIfPresent(out, 'state', nonemptyCell(fields, index, 'patient_primary_address_state'))
  setIfPresent(out, 'country', nonemptyCell(fields, index, 'patient_primary_address_country'))
  setIfPresent(out, 'postalCode', nonemptyCell(fields, index, 'patient_primary_address_zip_code'))

  const discarded = projectDiscardedAtCell(cellAt(fields, index, 'patient_discarded_at'))
  if (!discarded.ok) return { error: 'discarded_at' }
  out.deactivatedAt = discarded.value

  applyFeedEhrTimestamps(
    {
      patient_created_at: cellAt(fields, index, 'patient_created_at'),
      patient_updated_at: cellAt(fields, index, 'patient_updated_at'),
    },
    out,
  )

  return out
}
