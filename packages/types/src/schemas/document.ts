import { z } from 'zod'
import { DOCUMENT_MAX_BYTES, isDocumentContentType } from '../documents.js'
import { isDocumentHostTypeKey } from '../documentHostTypes.js'
import { isDocumentTypeKey } from '../documentTypes.js'
import { slugField } from './_fields.js'

const hostTypeField = z.string().refine((v) => isDocumentHostTypeKey(v), {
  message: 'hostType is not a valid document host type',
})

const documentTypeField = z.string().refine((v) => isDocumentTypeKey(v), {
  message: 'documentType is not a valid document type',
})

const contentTypeField = z.string().refine((v) => isDocumentContentType(v), {
  message: 'contentType is not an allowed content type',
})

const fileNameField = z
  .string()
  .trim()
  .min(1, 'fileName is required')
  .max(255, 'fileName is too long')
  .refine((v) => !v.includes('/') && !v.includes('\\') && !v.includes('\0'), {
    message: 'fileName must not contain path separators',
  })

const titleField = z.string().trim().min(1, 'title is required').max(255, 'title is too long')

const optionalNullableNotes = z.union([z.string().max(10000), z.null()]).optional()

const byteSizeField = z
  .number()
  .int('byteSize must be an integer')
  .positive('byteSize must be > 0')
  .max(DOCUMENT_MAX_BYTES, `byteSize must be <= ${DOCUMENT_MAX_BYTES}`)

/**
 * POST /api/documents — creates pending metadata and returns a presigned PUT URL.
 * orgId is set from organization context.
 */
export const createDocumentRequestSchema = z
  .object({
    hostType: hostTypeField,
    hostSlug: slugField,
    documentType: documentTypeField,
    title: titleField,
    fileName: fileNameField,
    contentType: contentTypeField,
    byteSize: byteSizeField,
    notes: optionalNullableNotes.default(null),
  })
  .strict()

/**
 * PATCH /api/documents/:slug — metadata only (title / type / notes).
 */
export const patchDocumentRequestSchema = z
  .object({
    documentType: documentTypeField.optional(),
    title: titleField.optional(),
    notes: optionalNullableNotes,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })

/** Empty body for POST /api/documents/:slug/confirm (reserved for future checksum). */
export const confirmDocumentRequestSchema = z.object({}).strict()

export const documentFormSchema = z.object({
  documentType: z.string().min(1, 'Document type is required'),
  title: z.string().min(1, 'Title is required'),
  notes: z.string().optional(),
})
