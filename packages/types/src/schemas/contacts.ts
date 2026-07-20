import { z } from 'zod'
import { addressPartFieldWithDefaultNull, emailField, nameField } from './_fields.js'

const optionalNullableString = z.union([z.string(), z.null()]).optional()
const optionalNullableEmail = z.union([emailField, z.null()]).optional()
const optionalNullableNotes = z.union([z.string().max(10000), z.null()]).optional()

const createContactShape = {
  name: nameField(255, 'name is required'),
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
  name: nameField(255).optional(),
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
  name: z.string().min(1, 'Name is required'),
  email: z.string().optional(),
  phone: z.string().optional(),
  title: z.string().optional(),
  notes: z.string().optional(),
})
