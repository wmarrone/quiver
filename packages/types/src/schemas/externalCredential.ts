import { z } from 'zod'
import { isCredentialTypeKey, type CredentialTypeKey } from '../credentialTypes.js'
import { isExternalCredentialHostTypeKey } from '../externalCredentialHostTypes.js'
import { nameField, slugField, trimmedTextFieldNullable, urlFieldNullable } from './_fields.js'

const hostTypeField = z.string().refine((v) => isExternalCredentialHostTypeKey(v), {
  message: 'hostType is not a valid external credential host type',
})

const credentialTypeField = z
  .string()
  .refine((v): v is CredentialTypeKey => isCredentialTypeKey(v), {
    message: 'credentialType is not a valid credential type',
  })

const optionalNullableSlug = z.union([slugField, z.null()]).optional()
const optionalNullableNotes = z.union([z.string().max(10000), z.null()]).optional()
const optionalNullableUsername = trimmedTextFieldNullable(255)
const optionalNullablePortalUrl = urlFieldNullable(2048)
const optionalNullableRotationNote = z.union([z.string().max(2000), z.null()]).optional()

/** Password encrypted with the app-fields KMS CMK (`EncryptedFieldService`); min 8 characters. */
export const externalCredentialPasswordField = z
  .string()
  .min(8, 'password must be at least 8 characters')
  .max(512, 'password is too long')

/**
 * POST /api/external-credentials — creates metadata + encrypted password column.
 */
export const createExternalCredentialRequestSchema = z
  .object({
    hostType: hostTypeField,
    hostSlug: slugField,
    credentialType: credentialTypeField,
    linkedContractSlug: optionalNullableSlug.default(null),
    label: nameField(255, 'label is required'),
    portalUrl: optionalNullablePortalUrl.default(null),
    username: optionalNullableUsername.default(null),
    password: externalCredentialPasswordField,
    notes: optionalNullableNotes.default(null),
    rotationNote: optionalNullableRotationNote.default(null),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.linkedContractSlug != null && v.hostType !== 'org' && v.hostType !== 'location') {
      ctx.addIssue({
        code: 'custom',
        path: ['linkedContractSlug'],
        message: 'Only practice or location credentials can be linked to a vendor contract.',
      })
    }
  })

/**
 * PATCH /api/external-credentials/:slug — metadata, type, and optional contract link (no password).
 */
export const patchExternalCredentialRequestSchema = z
  .object({
    label: nameField(255, 'label is required').optional(),
    portalUrl: optionalNullablePortalUrl,
    username: optionalNullableUsername,
    notes: optionalNullableNotes,
    credentialType: credentialTypeField.optional(),
    linkedContractSlug: optionalNullableSlug,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })

/**
 * GET /api/external-credentials query parameters.
 * Intentionally non-strict so unknown query keys accepted by prior versions continue to be ignored.
 */
const optionalQueryString = z.preprocess(
  (v) => (typeof v === 'string' ? v : undefined),
  z.string().optional(),
)

const optionalQueryBoolean = z.preprocess((v) => {
  if (typeof v === 'string') return v === '1' || v.toLowerCase() === 'true'
  return v === true
}, z.boolean())

export const listExternalCredentialsQuerySchema = z
  .object({
    hostType: optionalQueryString,
    hostSlug: optionalQueryString,
    linkedContractSlug: optionalQueryString,
    credentialType: optionalQueryString,
    includeDeactivated: optionalQueryBoolean.default(false),
  })
  .superRefine((v, ctx) => {
    if (v.hostSlug != null && v.hostType == null) {
      ctx.addIssue({
        code: 'custom',
        path: ['hostType'],
        message: 'hostType is required when hostSlug is provided.',
      })
    }
    if (v.hostType != null && !isExternalCredentialHostTypeKey(v.hostType)) {
      ctx.addIssue({
        code: 'custom',
        path: ['hostType'],
        message: 'Invalid hostType.',
      })
    }
    if (v.linkedContractSlug != null) {
      if (v.linkedContractSlug.trim().length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['linkedContractSlug'],
          message: 'linkedContractSlug must be non-empty.',
        })
      }
      if (v.hostType != null || v.hostSlug != null) {
        ctx.addIssue({
          code: 'custom',
          path: ['linkedContractSlug'],
          message: 'linkedContractSlug cannot be combined with hostType or hostSlug.',
        })
      }
    }
    if (v.credentialType != null && !isCredentialTypeKey(v.credentialType)) {
      ctx.addIssue({
        code: 'custom',
        path: ['credentialType'],
        message: 'Invalid credentialType.',
      })
    }
  })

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

/** Create form (UI) — includes password and required credential type. */
export const externalCredentialFormSchema = z.object({
  credentialType: z.string().refine((v) => isCredentialTypeKey(v), {
    message: 'Credential type is required',
  }),
  label: z.string().min(1, 'Label is required'),
  portalUrl: z.string().optional(),
  username: z.string().optional(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  notes: z.string().optional(),
})

/** Edit-metadata form (UI) — no password; credentialType optional to preserve legacy null rows. */
export const externalCredentialMetadataFormSchema = z.object({
  credentialType: z
    .string()
    .refine((v) => v === '' || isCredentialTypeKey(v), {
      message: 'Select a valid credential type',
    })
    .optional(),
  label: z.string().min(1, 'Label is required'),
  portalUrl: z.string().optional(),
  username: z.string().optional(),
  notes: z.string().optional(),
})
