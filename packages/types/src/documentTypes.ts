export interface DocumentTypeDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Conceptual type of an operational reference document.
 * DB stores `code`; API/UI use `key`.
 */
export const DOCUMENT_TYPES: readonly DocumentTypeDefinition[] = [
  {
    code: 1,
    key: 'contract',
    name: 'Contract',
    description: 'Signed agreement or contract document.',
  },
  {
    code: 2,
    key: 'license',
    name: 'License',
    description: 'License, permit, or registration document.',
  },
  {
    code: 3,
    key: 'certificate',
    name: 'Certificate',
    description: 'Calibration, compliance, or other certificate.',
  },
  {
    code: 4,
    key: 'invoice',
    name: 'Invoice',
    description: 'Invoice or billing document.',
  },
  {
    code: 5,
    key: 'insurance',
    name: 'Insurance',
    description: 'Insurance policy, certificate of insurance, etc.',
  },
  {
    code: 6,
    key: 'photo',
    name: 'Photo',
    description: 'Photograph of a location, asset, or space.',
  },
  {
    code: 7,
    key: 'manual',
    name: 'Manual',
    description: 'Equipment or facility manual / instructions.',
  },
  {
    code: 8,
    key: 'warranty',
    name: 'Warranty',
    description: 'Warranty documentation.',
  },
  {
    code: 9,
    key: 'other',
    name: 'Other',
    description: 'Other operational reference document.',
  },
] as const

export type DocumentTypeKey = (typeof DOCUMENT_TYPES)[number]['key']

export const DOCUMENT_TYPE_BY_CODE: ReadonlyMap<number, DocumentTypeDefinition> = new Map(
  DOCUMENT_TYPES.map((t) => [t.code, t]),
)

export const DOCUMENT_TYPE_BY_KEY: ReadonlyMap<string, DocumentTypeDefinition> = new Map(
  DOCUMENT_TYPES.map((t) => [t.key, t]),
)

export function isDocumentTypeKey(value: string): value is DocumentTypeKey {
  return DOCUMENT_TYPE_BY_KEY.has(value)
}
