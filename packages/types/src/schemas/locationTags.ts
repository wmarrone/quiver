import { z } from 'zod'
import { nameField, slugField } from './_fields.js'

const optionalNullableSlug = z.union([slugField, z.null()]).optional()

const createLocationTagShape = {
  name: nameField(255, 'name is required'),
  /** When operating as a Network, target practice in portfolio scope. */
  ownerPracticeSlug: optionalNullableSlug.default(null),
}

/**
 * POST /api/location-tags — strict; orgId is set from organization context.
 */
export const createLocationTagRequestSchema = z.object(createLocationTagShape).strict()

const patchLocationTagShape = {
  name: nameField(255).optional(),
}

/**
 * PATCH /api/location-tags — at least one field; strict.
 */
export const patchLocationTagRequestSchema = z
  .object(patchLocationTagShape)
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })

export const locationTagFormSchema = z.object({
  name: nameField(255, 'Name is required'),
  ownerPracticeSlug: z.string().optional(),
})
