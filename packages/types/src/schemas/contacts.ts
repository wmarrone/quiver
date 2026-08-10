import { z } from 'zod'
import {
  emailField,
  nameField,
  phoneExtFieldNullable,
  phoneExtFieldWithDefaultNull,
  phoneFieldNullable,
  phoneFieldWithDefaultNull,
  trimmedTextFieldNullable,
  trimmedTextFieldWithDefaultNull,
  withPhoneExtPromotion,
} from './_fields.js'

const optionalNullableEmail = z.union([emailField, z.null()]).optional()
const optionalNullableNotes = z.union([z.string().max(10000), z.null()]).optional()
const optionalNullablePrefix = trimmedTextFieldNullable(50)
const optionalNullableSuffix = trimmedTextFieldNullable(50)

const createContactShape = {
  prefix: optionalNullablePrefix.default(null),
  firstName: nameField(120, 'first name is required'),
  lastName: nameField(120, 'last name is required'),
  suffix: optionalNullableSuffix.default(null),
  email: optionalNullableEmail.default(null),
  phone: phoneFieldWithDefaultNull,
  phoneExt: phoneExtFieldWithDefaultNull,
  title: trimmedTextFieldWithDefaultNull(255),
  notes: optionalNullableNotes.default(null),
}

/**
 * POST /api/contacts — strict; orgId is set from organization context.
 */
export const createContactRequestSchema = withPhoneExtPromotion(
  z.object(createContactShape).strict(),
)

const patchContactShape = {
  prefix: optionalNullablePrefix,
  firstName: nameField(120).optional(),
  lastName: nameField(120).optional(),
  suffix: optionalNullableSuffix,
  email: optionalNullableEmail,
  phone: phoneFieldNullable,
  phoneExt: phoneExtFieldNullable,
  title: trimmedTextFieldNullable(255),
  notes: optionalNullableNotes,
}

/**
 * PATCH /api/contacts — at least one field; strict.
 */
export const patchContactRequestSchema = withPhoneExtPromotion(
  z
    .object(patchContactShape)
    .strict()
    .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' }),
)

export const contactFormSchema = withPhoneExtPromotion(
  z.object({
    prefix: trimmedTextFieldNullable(50),
    firstName: nameField(120, 'First name is required'),
    lastName: nameField(120, 'Last name is required'),
    suffix: trimmedTextFieldNullable(50),
    email: optionalNullableEmail,
    phone: phoneFieldNullable,
    phoneExt: phoneExtFieldNullable,
    title: trimmedTextFieldNullable(255),
    notes: z.string().optional(),
  }),
)
