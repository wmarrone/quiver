import { z } from 'zod'
import { nameField, addressPartFieldWithDefaultNull, countryField } from './_fields.js'

const locationTypeEnum = z.enum(['physical', 'virtual'])

const isoDateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD')

const createLocationShape = {
  name: nameField(255, 'name is required'),
  type: locationTypeEnum,
  addressLine1: addressPartFieldWithDefaultNull,
  addressLine2: addressPartFieldWithDefaultNull,
  city: addressPartFieldWithDefaultNull,
  state: addressPartFieldWithDefaultNull,
  postalCode: addressPartFieldWithDefaultNull,
  country: z.preprocess((v) => (v === undefined || v === null ? 'US' : v), countryField),
  phone: addressPartFieldWithDefaultNull,
  openedOn: isoDateField.nullable().optional(),
}

/**
 * POST /api/locations — strict; `country` defaults to "US" (uppercased).
 */
export const createLocationRequestSchema = z.object(createLocationShape).strict()

const patchLocationShape = {
  name: nameField(255).optional(),
  type: locationTypeEnum.optional(),
  addressLine1: z.union([z.string(), z.null()]).optional(),
  addressLine2: z.union([z.string(), z.null()]).optional(),
  city: z.union([z.string(), z.null()]).optional(),
  state: z.union([z.string(), z.null()]).optional(),
  postalCode: z.union([z.string(), z.null()]).optional(),
  country: countryField.optional(),
  phone: z.union([z.string(), z.null()]).optional(),
  openedOn: isoDateField.nullable().optional(),
}

/**
 * PATCH /api/locations — at least one field; strict.
 */
export const patchLocationRequestSchema = z
  .object(patchLocationShape)
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })

/**
 * org-admin location dialog — strings/optional lines; `country` min length 2; submit handler maps to API.
 */
export const locationFormSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  type: z.enum(['physical', 'virtual']),
  addressLine1: z.string().optional(),
  addressLine2: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  postalCode: z.string().optional(),
  country: z.string().min(2, 'Country code'),
  phone: z.string().optional(),
  openedOn: z.string().optional(),
})
