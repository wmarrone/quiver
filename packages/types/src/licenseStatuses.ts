export interface LicenseStatusDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Status vocabulary for `ops_license.status`.
 * DB stores `code`; API/UI use `key`.
 * Distinct from contract statuses (includes pending_renewal).
 */
export const LICENSE_STATUSES: readonly LicenseStatusDefinition[] = [
  {
    code: 1,
    key: 'active',
    name: 'Active',
    description: 'License is currently valid.',
  },
  {
    code: 2,
    key: 'pending_renewal',
    name: 'Pending renewal',
    description: 'License renewal is in progress or due soon.',
  },
  {
    code: 3,
    key: 'expired',
    name: 'Expired',
    description: 'License has expired.',
  },
] as const

export type LicenseStatusKey = (typeof LICENSE_STATUSES)[number]['key']

export const LICENSE_STATUS_BY_CODE: ReadonlyMap<number, LicenseStatusDefinition> = new Map(
  LICENSE_STATUSES.map((t) => [t.code, t]),
)

export const LICENSE_STATUS_BY_KEY: ReadonlyMap<string, LicenseStatusDefinition> = new Map(
  LICENSE_STATUSES.map((t) => [t.key, t]),
)

export function isLicenseStatusKey(value: string): value is LicenseStatusKey {
  return LICENSE_STATUS_BY_KEY.has(value)
}
