export interface ExternalCredentialHostTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Polymorphic host for operational `external_credential` rows.
 * DB stores `code`; API/UI use `key`.
 * Codes 1–5 align with document hosts; `vendor` is credentials-only (code 6).
 */
export const EXTERNAL_CREDENTIAL_HOST_TYPES: readonly ExternalCredentialHostTypeDefinition[] = [
  {
    code: 1,
    key: 'org',
    name: 'Organization',
    description: 'Practice-level external credentials.',
  },
  {
    code: 2,
    key: 'location',
    name: 'Location',
    description: 'Credentials attached to a clinic location.',
  },
  {
    code: 3,
    key: 'equipment',
    name: 'Equipment',
    description: 'Credentials attached to a piece of equipment.',
  },
  {
    code: 4,
    key: 'vendor_contract',
    name: 'Vendor contract',
    description: 'Credentials attached to a vendor contract (portal logins, etc.).',
  },
  {
    code: 5,
    key: 'ops_license',
    name: 'Ops license',
    description: 'Credentials attached to a facility/operating license.',
  },
  {
    code: 6,
    key: 'vendor',
    name: 'Vendor',
    description: 'Credentials attached to a vendor (shared across contracts).',
  },
] as const

export type ExternalCredentialHostTypeKey = (typeof EXTERNAL_CREDENTIAL_HOST_TYPES)[number]['key']

export const EXTERNAL_CREDENTIAL_HOST_TYPE_BY_CODE: ReadonlyMap<
  number,
  ExternalCredentialHostTypeDefinition
> = new Map(EXTERNAL_CREDENTIAL_HOST_TYPES.map((t) => [t.code, t]))

export const EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY: ReadonlyMap<
  string,
  ExternalCredentialHostTypeDefinition
> = new Map(EXTERNAL_CREDENTIAL_HOST_TYPES.map((t) => [t.key, t]))

export function isExternalCredentialHostTypeKey(
  value: string,
): value is ExternalCredentialHostTypeKey {
  return EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.has(value)
}
