export interface CredentialTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Closed credential type vocabulary for `external_credential.credential_type`.
 * DB stores `code`; API/UI use `key`.
 * Array order is the dropdown order, with `other` always last.
 * Never renumber codes after release; append new types with the next integer code before `other`.
 */
export const CREDENTIAL_TYPES = [
  {
    code: 1,
    key: 'vendor_portal',
    name: 'Vendor portal',
    description: 'Vendor ordering, billing, or support portal login.',
  },
  {
    code: 2,
    key: 'payer_portal',
    name: 'Payer portal',
    description: 'Insurance payer or clearinghouse portal login.',
  },
  {
    code: 3,
    key: 'government_tax_portal',
    name: 'Government or tax portal',
    description: 'Federal, state, or local government or tax filing portal login.',
  },
  {
    code: 4,
    key: 'utility_account',
    name: 'Utility account',
    description: 'Electric, gas, water, telecom, or facility utility account login.',
  },
  {
    code: 5,
    key: 'software_it_login',
    name: 'Software or IT login',
    description: 'Practice software, EHR, IT, or SaaS administration login.',
  },
  {
    code: 6,
    key: 'bank_financing',
    name: 'Bank or financing',
    description: 'Banking, merchant processing, or financing portal login.',
  },
  {
    code: 7,
    key: 'other',
    name: 'Other',
    description: 'Other external portal or account login.',
  },
] as const satisfies readonly CredentialTypeDefinition[]

export type CredentialTypeKey = (typeof CREDENTIAL_TYPES)[number]['key']

export const CREDENTIAL_TYPE_BY_CODE: ReadonlyMap<number, (typeof CREDENTIAL_TYPES)[number]> =
  new Map(CREDENTIAL_TYPES.map((t) => [t.code, t]))

export const CREDENTIAL_TYPE_BY_KEY: ReadonlyMap<string, (typeof CREDENTIAL_TYPES)[number]> =
  new Map(CREDENTIAL_TYPES.map((t) => [t.key, t]))

export function isCredentialTypeKey(value: string): value is CredentialTypeKey {
  return CREDENTIAL_TYPE_BY_KEY.has(value)
}
