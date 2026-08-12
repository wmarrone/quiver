/**
 * Allowed Content-Type values for operational document uploads.
 * Enforced at create/presign time (app-side).
 */
export const DOCUMENT_CONTENT_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/png',
] as const

export type DocumentContentType = (typeof DOCUMENT_CONTENT_TYPES)[number]

export const DOCUMENT_CONTENT_TYPE_SET: ReadonlySet<string> = new Set(DOCUMENT_CONTENT_TYPES)

export function isDocumentContentType(value: string): value is DocumentContentType {
  return DOCUMENT_CONTENT_TYPE_SET.has(value)
}

/**
 * Content types browsers can display natively (new tab). Word is download-only.
 */
export const VIEWABLE_DOCUMENT_CONTENT_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
] as const satisfies readonly DocumentContentType[]

export type ViewableDocumentContentType = (typeof VIEWABLE_DOCUMENT_CONTENT_TYPES)[number]

const VIEWABLE_DOCUMENT_CONTENT_TYPE_SET: ReadonlySet<string> = new Set(
  VIEWABLE_DOCUMENT_CONTENT_TYPES,
)

export function isViewableDocumentContentType(value: string): value is ViewableDocumentContentType {
  return VIEWABLE_DOCUMENT_CONTENT_TYPE_SET.has(value)
}

/** Max upload size (25 MiB). */
export const DOCUMENT_MAX_BYTES = 25 * 1024 * 1024
