import { z } from 'zod'
import {
  countryField,
  nameField,
  phoneExtFieldNullable,
  phoneExtFieldWithDefaultNull,
  phoneFieldNullable,
  phoneFieldWithDefaultNull,
  slugField,
  trimmedTextFieldNullable,
  trimmedTextFieldWithDefaultNull,
  urlFieldNullable,
  urlFieldWithDefaultNull,
  withPhoneExtPromotion,
  withUsAddressNormalization,
} from './_fields.js'

const optionalNullableNotes = z.union([z.string().max(10000), z.null()]).optional()
const optionalNullableContactSlug = z.union([slugField, z.null()]).optional()

const createVendorShape = {
  name: nameField(255, 'name is required'),
  website: urlFieldWithDefaultNull(512),
  phone: phoneFieldWithDefaultNull,
  phoneExt: phoneExtFieldWithDefaultNull,
  addressLine1: trimmedTextFieldWithDefaultNull(255),
  addressLine2: trimmedTextFieldWithDefaultNull(255),
  city: trimmedTextFieldWithDefaultNull(100),
  state: trimmedTextFieldWithDefaultNull(100),
  postalCode: trimmedTextFieldWithDefaultNull(20),
  country: z.preprocess((v) => (v === undefined || v === null ? 'US' : v), countryField),
  notes: optionalNullableNotes.default(null),
  defaultContactSlug: optionalNullableContactSlug.default(null),
}

/**
 * POST /api/vendors — strict; `country` defaults to "US"; orgId from context.
 */
export const createVendorRequestSchema = withPhoneExtPromotion(
  withUsAddressNormalization(z.object(createVendorShape).strict(), {
    stateKey: 'state',
    postalKey: 'postalCode',
  }),
)

const patchVendorShape = {
  name: nameField(255).optional(),
  website: urlFieldNullable(512),
  phone: phoneFieldNullable,
  phoneExt: phoneExtFieldNullable,
  addressLine1: trimmedTextFieldNullable(255),
  addressLine2: trimmedTextFieldNullable(255),
  city: trimmedTextFieldNullable(100),
  state: trimmedTextFieldNullable(100),
  postalCode: trimmedTextFieldNullable(20),
  country: countryField.optional(),
  notes: optionalNullableNotes,
  defaultContactSlug: optionalNullableContactSlug,
}

/**
 * PATCH /api/vendors — at least one field; strict.
 */
export const patchVendorRequestSchema = withPhoneExtPromotion(
  withUsAddressNormalization(
    z
      .object(patchVendorShape)
      .strict()
      .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' }),
    { stateKey: 'state', postalKey: 'postalCode' },
  ),
)

export const vendorFormSchema = withPhoneExtPromotion(
  withUsAddressNormalization(
    z.object({
      name: nameField(255, 'Name is required'),
      website: urlFieldNullable(512),
      phone: phoneFieldNullable,
      phoneExt: phoneExtFieldNullable,
      addressLine1: trimmedTextFieldNullable(255),
      addressLine2: trimmedTextFieldNullable(255),
      city: trimmedTextFieldNullable(100),
      state: z.string().optional(),
      postalCode: z.string().optional(),
      country: z.string().min(2, 'Country code').transform((s) => s.toUpperCase()),
      notes: z.string().optional(),
      defaultContactSlug: z.string().optional(),
    }),
    { stateKey: 'state', postalKey: 'postalCode' },
  ),
)
