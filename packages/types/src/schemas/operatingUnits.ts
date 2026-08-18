import { z } from 'zod'
import {
  nameField,
  slugField,
  trimmedIdentifierFieldNullable,
  trimmedIdentifierFieldWithDefaultNull,
} from './_fields.js'

const optionalNullableSlug = z.union([slugField, z.null()]).optional()

const createOperatingUnitShape = {
  name: nameField(255, 'name is required'),
  code: trimmedIdentifierFieldWithDefaultNull(64),
  /** When operating as a Network, target practice in portfolio scope. */
  ownerPracticeSlug: optionalNullableSlug.default(null),
}

/**
 * POST /api/operating-units — strict; orgId is set from organization context.
 */
export const createOperatingUnitRequestSchema = z.object(createOperatingUnitShape).strict()

const patchOperatingUnitShape = {
  name: nameField(255).optional(),
  code: trimmedIdentifierFieldNullable(64),
}

/**
 * PATCH /api/operating-units — at least one field; strict.
 */
export const patchOperatingUnitRequestSchema = z
  .object(patchOperatingUnitShape)
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })

export const operatingUnitFormSchema = z.object({
  name: nameField(255, 'Name is required'),
  code: trimmedIdentifierFieldNullable(64),
  ownerPracticeSlug: z.string().optional(),
})

export const putOperatingUnitMembersRequestSchema = z
  .object({
    leafUnitSlugs: z.array(slugField),
    locationSlugs: z.array(slugField),
  })
  .strict()
