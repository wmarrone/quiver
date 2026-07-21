import { z } from 'zod'
import { emailField, locationIdsField, slugField } from './_fields.js'

const FIRST_LAST_MAX = 100

function firstOrLastNameField(which: 'firstName' | 'lastName') {
  return z
    .string()
    .trim()
    .min(1, `${which} must not be empty`)
    .max(FIRST_LAST_MAX, `${which} is too long`)
}

/**
 * POST /api/users — org context; strict body. Email normalized; `isAdmin` defaults false; `locationIds` defaults [].
 */
export const createUserRequestSchema = z
  .object({
    email: emailField,
    isAdmin: z.boolean({ error: 'isAdmin must be a boolean' }).default(false),
    isProvider: z.boolean({ error: 'isProvider must be a boolean' }).default(false),
    locationIds: z.array(z.number().int().positive()).default([]),
  })
  .strict()

const patchUserFields = z
  .object({
    email: emailField.optional(),
    firstName: firstOrLastNameField('firstName').optional(),
    lastName: firstOrLastNameField('lastName').optional(),
    isAdmin: z.boolean().optional(),
    isProvider: z.boolean().optional(),
    locationIds: locationIdsField.optional(),
  })
  .strict()

/**
 * PATCH /api/users — at least one field required.
 */
export const patchUserRequestSchema = patchUserFields.refine((v) => Object.keys(v).length > 0, {
  message:
    'At least one of email, firstName, lastName, isAdmin, isProvider, or locationIds is required',
})

/**
 * POST /api/users/from-ehr-user — materialize/link a platform User for an EHR staff row.
 */
export const ensureUserFromEhrUserRequestSchema = z
  .object({
    ehrUserSlug: slugField,
  })
  .strict()

/**
 * org-admin "add user" form (convenience: `.email()` for UX, server uses stricter `emailField`).
 */
export const addUserFormSchema = z.object({
  email: z.string().min(1, 'Email is required').email('Enter a valid email'),
  isAdmin: z.boolean(),
  isProvider: z.boolean(),
  locationIds: z.array(z.number()),
})

/**
 * org-admin "edit user" form — role + locations only in this release.
 */
export const editUserFormSchema = z.object({
  isAdmin: z.boolean(),
  isProvider: z.boolean(),
  locationIds: z.array(z.number()),
})
