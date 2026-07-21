export interface ClinicTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Operational clinic-role vocabulary for `location.clinic_type`.
 * Distinct from `location.type` (physical/virtual). DB stores `code`; API/UI use `key`.
 */
export const CLINIC_TYPES: readonly ClinicTypeDefinition[] = [
  {
    code: 1,
    key: 'primary',
    name: 'Primary Clinic',
    description: 'Primary / flagship clinic for the practice.',
  },
  {
    code: 2,
    key: 'satellite',
    name: 'Satellite Clinic',
    description: 'Secondary satellite clinic.',
  },
  {
    code: 3,
    key: 'mobile',
    name: 'Mobile Clinic',
    description: 'Mobile or traveling clinic.',
  },
] as const

export type ClinicTypeKey = (typeof CLINIC_TYPES)[number]['key']

export const CLINIC_TYPE_BY_CODE: ReadonlyMap<number, ClinicTypeDefinition> = new Map(
  CLINIC_TYPES.map((t) => [t.code, t]),
)

export const CLINIC_TYPE_BY_KEY: ReadonlyMap<string, ClinicTypeDefinition> = new Map(
  CLINIC_TYPES.map((t) => [t.key, t]),
)

export function isClinicTypeKey(value: string): value is ClinicTypeKey {
  return CLINIC_TYPE_BY_KEY.has(value)
}
