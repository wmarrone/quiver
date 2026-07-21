export interface DocumentStatusDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Upload lifecycle for an operational document.
 * DB stores `code`; API/UI use `key`.
 */
export const DOCUMENT_STATUSES: readonly DocumentStatusDefinition[] = [
  {
    code: 1,
    key: 'pending',
    name: 'Pending',
    description: 'Metadata created; object not yet confirmed in S3.',
  },
  {
    code: 2,
    key: 'stored',
    name: 'Stored',
    description: 'Object confirmed present in S3.',
  },
] as const

export type DocumentStatusKey = (typeof DOCUMENT_STATUSES)[number]['key']

export const DOCUMENT_STATUS_BY_CODE: ReadonlyMap<number, DocumentStatusDefinition> = new Map(
  DOCUMENT_STATUSES.map((t) => [t.code, t]),
)

export const DOCUMENT_STATUS_BY_KEY: ReadonlyMap<string, DocumentStatusDefinition> = new Map(
  DOCUMENT_STATUSES.map((t) => [t.key, t]),
)

export function isDocumentStatusKey(value: string): value is DocumentStatusKey {
  return DOCUMENT_STATUS_BY_KEY.has(value)
}
