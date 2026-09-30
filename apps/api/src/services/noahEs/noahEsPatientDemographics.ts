import { utcDateOnlyString } from '../../cdr/adapters/suno/noahKbExportParser'

/** Column lengths already on `cdr_patient`. A value that does not fit is skipped. */
const LIMITS = {
  givenName: 100,
  familyName: 100,
  middleName: 100,
  email: 255,
  phone: 20,
  addressLine1: 255,
  addressLine2: 255,
  city: 100,
  state: 32,
  country: 128,
  postalCode: 32,
} as const

export type NoahEsDemographicColumn = keyof typeof LIMITS | 'dateOfBirth'

export type NoahEsDemographicPatch = Partial<Record<NoahEsDemographicColumn, string>>

/**
 * Copy only columns the patient table already stores. SSN, numeric gender,
 * title, and phone type stay in the capture.
 */
export function readNoahEsChartDemographics(chart: unknown): {
  patch: NoahEsDemographicPatch
  skippedFields: NoahEsDemographicColumn[]
} {
  const patch: NoahEsDemographicPatch = {}
  const skippedFields: NoahEsDemographicColumn[] = []
  if (chart == null || typeof chart !== 'object' || Array.isArray(chart)) {
    return { patch, skippedFields }
  }
  const record = chart as Record<string, unknown>
  assign(
    patch,
    skippedFields,
    'givenName',
    stringField(record, 'firstName', 'FirstName'),
    LIMITS.givenName,
  )
  assign(
    patch,
    skippedFields,
    'familyName',
    stringField(record, 'lastName', 'LastName'),
    LIMITS.familyName,
  )
  assign(
    patch,
    skippedFields,
    'middleName',
    stringField(record, 'middleName', 'MiddleName'),
    LIMITS.middleName,
  )
  assign(
    patch,
    skippedFields,
    'email',
    stringField(record, 'emailAddress', 'EmailAddress'),
    LIMITS.email,
  )
  assign(
    patch,
    skippedFields,
    'phone',
    stringField(record, 'homePhone', 'HomePhone') ??
      stringField(record, 'mobilePhone', 'MobilePhone'),
    LIMITS.phone,
  )
  assign(
    patch,
    skippedFields,
    'addressLine1',
    stringField(record, 'address1', 'Address1'),
    LIMITS.addressLine1,
  )
  assign(
    patch,
    skippedFields,
    'addressLine2',
    stringField(record, 'address2', 'Address2'),
    LIMITS.addressLine2,
  )
  assign(patch, skippedFields, 'city', stringField(record, 'city', 'City'), LIMITS.city)
  assign(patch, skippedFields, 'state', stringField(record, 'province', 'Province'), LIMITS.state)
  assign(patch, skippedFields, 'country', stringField(record, 'country', 'Country'), LIMITS.country)
  assign(patch, skippedFields, 'postalCode', stringField(record, 'zip', 'Zip'), LIMITS.postalCode)

  const birth = stringField(record, 'birthDate', 'BirthDate')
  if (birth != null) {
    const date = utcDateOnlyString(birth.slice(0, 10))
    if (date == null) skippedFields.push('dateOfBirth')
    else patch.dateOfBirth = date
  }
  return { patch, skippedFields }
}

export function readNoahEsPatientNo(chart: unknown): string | null {
  if (chart == null || typeof chart !== 'object' || Array.isArray(chart)) return null
  return stringField(chart as Record<string, unknown>, 'patientNo', 'PatientNo')
}

/**
 * Suno matches fill only columns that are null. A noah_es-owned row is
 * overwritten from the current chart. A missing chart field leaves the column.
 */
export function demographicColumnsToWrite(
  existing: Partial<Record<NoahEsDemographicColumn, string | null>>,
  incoming: NoahEsDemographicPatch,
  ownedByNoahEs: boolean,
): NoahEsDemographicPatch {
  const patch: NoahEsDemographicPatch = {}
  for (const [key, value] of Object.entries(incoming) as Array<[NoahEsDemographicColumn, string]>) {
    if (!ownedByNoahEs && existing[key] != null && existing[key] !== '') continue
    patch[key] = value
  }
  return patch
}

function assign(
  patch: NoahEsDemographicPatch,
  skipped: NoahEsDemographicColumn[],
  column: NoahEsDemographicColumn,
  value: string | null,
  limit: number,
): void {
  if (value == null) return
  if (value.length > limit) {
    skipped.push(column)
    return
  }
  patch[column] = value
}

function stringField(record: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  }
  return null
}
