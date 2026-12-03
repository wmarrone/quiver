export interface DocumentHostTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Polymorphic host for operational `document` rows.
 * DB stores `code`; API/UI use `key`.
 */
export const DOCUMENT_HOST_TYPES = [
  {
    code: 1,
    key: 'org',
    name: 'Organization',
    description: 'Practice-level operational documents.',
  },
  {
    code: 2,
    key: 'location',
    name: 'Location',
    description: 'Documents attached to a clinic location.',
  },
  {
    code: 3,
    key: 'equipment',
    name: 'Equipment',
    description: 'Documents attached to a piece of equipment.',
  },
  {
    code: 4,
    key: 'vendor_contract',
    name: 'Vendor contract',
    description: 'Documents attached to a vendor contract (leases, insurance, etc.).',
  },
  {
    code: 5,
    key: 'ops_license',
    name: 'Ops license',
    description: 'Documents attached to a facility/operating license.',
  },
  {
    code: 6,
    key: 'staff',
    name: 'Staff',
    description: 'Operational licensure documents attached to a staff member.',
  },
] as const satisfies readonly DocumentHostTypeDefinition[]

export type DocumentHostTypeKey = (typeof DOCUMENT_HOST_TYPES)[number]['key']

export const DOCUMENT_HOST_TYPE_BY_CODE: ReadonlyMap<number, (typeof DOCUMENT_HOST_TYPES)[number]> =
  new Map(DOCUMENT_HOST_TYPES.map((t) => [t.code, t]))

export const DOCUMENT_HOST_TYPE_BY_KEY: ReadonlyMap<string, (typeof DOCUMENT_HOST_TYPES)[number]> =
  new Map(DOCUMENT_HOST_TYPES.map((t) => [t.key, t]))

export function isDocumentHostTypeKey(value: string): value is DocumentHostTypeKey {
  return DOCUMENT_HOST_TYPE_BY_KEY.has(value)
}
