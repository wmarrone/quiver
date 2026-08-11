import { z } from 'zod'
import { isExternalCredentialHostTypeKey } from '../externalCredentialHostTypes.js'
import {
  nameField,
  slugField,
  trimmedTextFieldNullable,
  urlFieldNullable,
} from './_fields.js'

const hostTypeField = z.string().refine((v) => isExternalCredentialHostTypeKey(v), {
  message: 'hostType is not a valid external credential host type',
})

const optionalNullableNotes = z.union([z.string().max(10000), z.null()]).optional()
const optionalNullableUsername = trimmedTextFieldNullable(255)
const optionalNullablePortalUrl = urlFieldNullable(2048)
const optionalNullableRotationNote = z.union([z.string().max(2000), z.null()]).optional()

/** Password stored in Secrets Manager; min 8 characters. */
export const externalCredentialPasswordField = z
  .string()
  .min(8, 'password must be at least 8 characters')
  .max(512, 'password is too long')

/**
 * POST /api/external-credentials — creates metadata + Secrets Manager secret.
 */
export const createExternalCredentialRequestSchema = z
  .object({
    hostType: hostTypeField,
    hostSlug: slugField,
    label: nameField(255, 'label is required'),
    portalUrl: optionalNullablePortalUrl.default(null),
    username: optionalNullableUsername.default(null),
    password: externalCredentialPasswordField,
    notes: optionalNullableNotes.default(null),
    rotationNote: optionalNullableRotationNote.default(null),
  })
  .strict()

/**
 * PATCH /api/external-credentials/:slug — metadata only (no password).
 */
export const patchExternalCredentialRequestSchema = z
  .object({
    label: nameField(255, 'label is required').optional(),
    portalUrl: optionalNullablePortalUrl,
    username: optionalNullableUsername,
    notes: optionalNullableNotes,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })

/**
 * PUT /api/external-credentials/:slug/secret — rotate password (and optional username).
 */
export const rotateExternalCredentialSecretRequestSchema = z
  .object({
    password: externalCredentialPasswordField,
    username: optionalNullableUsername,
    note: optionalNullableRotationNote,
  })
  .strict()

/** Create form (UI) — includes password. */
export const externalCredentialFormSchema = z.object({
  label: z.string().min(1, 'Label is required'),
  portalUrl: z.string().optional(),
  username: z.string().optional(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  notes: z.string().optional(),
})

/** Edit-metadata form (UI) — no password. */
export const externalCredentialMetadataFormSchema = z.object({
  label: z.string().min(1, 'Label is required'),
  portalUrl: z.string().optional(),
  username: z.string().optional(),
  notes: z.string().optional(),
})
