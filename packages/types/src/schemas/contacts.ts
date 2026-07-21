import { z } from 'zod'
import { addressPartFieldWithDefaultNull, emailField, nameField } from './_fields.js'

const optionalNullableString = z.union([z.string(), z.null()]).optional()
const optionalNullableEmail = z.union([emailField, z.null()]).optional()
const optionalNullableNotes = z.union([z.string().max(10000), z.null()]).optional()
const optionalNullablePrefix = z.union([z.string().max(50), z.null()]).optional()
const optionalNullableSuffix = z.union([z.string().max(50), z.null()]).optional()

const createContactShape = {
  prefix: optionalNullablePrefix.default(null),
  firstName: nameField(120, 'first name is required'),
  lastName: nameField(120, 'last name is required'),
  suffix: optionalNullableSuffix.default(null),
  email: optionalNullableEmail.default(null),
  phone: addressPartFieldWithDefaultNull,
  title: addressPartFieldWithDefaultNull,
  notes: optionalNullableNotes.default(null),
}

/**
 * POST /api/contacts — strict; orgId is set from organization context.
 */
export const createContactRequestSchema = z.object(createContactShape).strict()

const patchContactShape = {
  prefix: optionalNullablePrefix,
  firstName: nameField(120).optional(),
  lastName: nameField(120).optional(),
  suffix: optionalNullableSuffix,
  email: optionalNullableEmail,
  phone: optionalNullableString,
  title: optionalNullableString,
  notes: optionalNullableNotes,
}

/**
 * PATCH /api/contacts — at least one field; strict.
 */
export const patchContactRequestSchema = z
  .object(patchContactShape)
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })

export const contactFormSchema = z.object({
  prefix: z.string().optional(),
  firstName: z.string().min(1, 'First name is required'),
  lastName: z.string().min(1, 'Last name is required'),
  suffix: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  title: z.string().optional(),
  notes: z.string().optional(),
})
