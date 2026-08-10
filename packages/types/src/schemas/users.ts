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
 * org-admin "add user" form.
 * When the org has invite domains, use local-part + domain select (`splitEmail`);
 * otherwise fall back to a full email field (platform / no domains).
 */
export const addUserFormSchema = z
  .object({
    splitEmail: z.boolean(),
    localPart: z.string(),
    emailDomain: z.string(),
    email: z.string(),
    isAdmin: z.boolean(),
    isProvider: z.boolean(),
    locationIds: z.array(z.number()),
  })
  .superRefine((v, ctx) => {
    if (v.splitEmail) {
      const local = v.localPart.trim()
      if (local.length === 0) {
        ctx.addIssue({ code: 'custom', message: 'Username is required', path: ['localPart'] })
        return
      }
      if (local.includes('@')) {
        ctx.addIssue({
          code: 'custom',
          message: 'Enter only the part before @',
          path: ['localPart'],
        })
        return
      }
      const domain = v.emailDomain.trim()
      if (domain.length === 0) {
        ctx.addIssue({ code: 'custom', message: 'Domain is required', path: ['emailDomain'] })
        return
      }
      const composed = `${local}@${domain}`.toLowerCase()
      if (!z.string().email().safeParse(composed).success) {
        ctx.addIssue({ code: 'custom', message: 'Enter a valid username', path: ['localPart'] })
      }
      return
    }
    const email = v.email.trim()
    if (email.length === 0) {
      ctx.addIssue({ code: 'custom', message: 'Email is required', path: ['email'] })
      return
    }
    if (!z.string().email().safeParse(email).success) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid email', path: ['email'] })
    }
  })

export function composeAddUserEmail(values: {
  splitEmail: boolean
  localPart: string
  emailDomain: string
  email: string
}): string {
  if (values.splitEmail) {
    return `${values.localPart.trim()}@${values.emailDomain.trim()}`.toLowerCase()
  }
  return values.email.trim().toLowerCase()
}

/**
 * org-admin "edit user" form — role + locations only in this release.
 */
export const editUserFormSchema = z.object({
  isAdmin: z.boolean(),
  isProvider: z.boolean(),
  locationIds: z.array(z.number()),
})
