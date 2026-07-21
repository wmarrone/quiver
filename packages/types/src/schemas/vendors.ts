import { z } from 'zod'
import { addressPartFieldWithDefaultNull, countryField, nameField, slugField } from './_fields.js'

const optionalNullableString = z.union([z.string(), z.null()]).optional()
const optionalNullableNotes = z.union([z.string().max(10000), z.null()]).optional()
const optionalNullableWebsite = z
  .union([z.string().max(512), z.null()])
  .optional()
  .default(null)
const optionalNullableContactSlug = z.union([slugField, z.null()]).optional()

const createVendorShape = {
  name: nameField(255, 'name is required'),
  website: optionalNullableWebsite,
  phone: addressPartFieldWithDefaultNull,
  addressLine1: addressPartFieldWithDefaultNull,
  addressLine2: addressPartFieldWithDefaultNull,
  city: addressPartFieldWithDefaultNull,
  state: addressPartFieldWithDefaultNull,
  postalCode: addressPartFieldWithDefaultNull,
  country: z.preprocess((v) => (v === undefined || v === null ? 'US' : v), countryField),
  notes: optionalNullableNotes.default(null),
  defaultContactSlug: optionalNullableContactSlug.default(null),
}

/**
 * POST /api/vendors — strict; `country` defaults to "US"; orgId from context.
 */
export const createVendorRequestSchema = z.object(createVendorShape).strict()

const patchVendorShape = {
  name: nameField(255).optional(),
  website: z.union([z.string().max(512), z.null()]).optional(),
  phone: optionalNullableString,
  addressLine1: optionalNullableString,
  addressLine2: optionalNullableString,
  city: optionalNullableString,
  state: optionalNullableString,
  postalCode: optionalNullableString,
  country: countryField.optional(),
  notes: optionalNullableNotes,
  defaultContactSlug: optionalNullableContactSlug,
}

/**
 * PATCH /api/vendors — at least one field; strict.
 */
export const patchVendorRequestSchema = z
  .object(patchVendorShape)
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })

export const vendorFormSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  website: z.string().optional(),
  phone: z.string().optional(),
  addressLine1: z.string().optional(),
  addressLine2: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  postalCode: z.string().optional(),
  country: z.string().min(2, 'Country code'),
  notes: z.string().optional(),
  defaultContactSlug: z.string().optional(),
})
