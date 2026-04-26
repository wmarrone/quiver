import { z } from 'zod'
import { ORG_TYPE_BY_CODE } from '../orgTypes.js'

const SLUG_MAX = 24
const SLUG_RE = /^[a-z0-9]+$/i

function validOrgTypeCode(n: number): boolean {
  return ORG_TYPE_BY_CODE.has(n)
}

const orgTypeField = z
  .number({ invalid_type_error: 'type must be an integer' })
  .int('type must be an integer')
  .refine((n) => validOrgTypeCode(n), { message: 'type is not a valid organization type' })

const slugField = z
  .string()
  .min(1, 'slug must be 1–24 alphanumeric characters')
  .max(SLUG_MAX, 'slug must be 1–24 alphanumeric characters')
  .regex(SLUG_RE, 'slug must be 1–24 alphanumeric characters')

/**
 * Matches {@link parseCreateOrgBody} in `apps/api/src/schemas/orgs.ts` for SPA validation.
 */
export const createOrgRequestSchema = z.object({
  name: z.string().trim().min(1, 'name is required').max(255, 'name is too long'),
  type: orgTypeField,
  slug: z.preprocess((v) => (v === '' || v == null ? undefined : v), slugField.optional()),
  isHipaaCe: z.boolean().optional(),
})

export type CreateOrgFormValues = z.infer<typeof createOrgRequestSchema>

/**
 * Partial update / edit form — fields optional; aligns with API patch rules.
 */
export const patchOrgFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'name must be a non-empty string')
    .max(255, 'name is too long')
    .optional(),
  type: orgTypeField.optional(),
  slug: z.preprocess((v) => (v === '' || v == null ? undefined : v), slugField.optional()),
  isHipaaCe: z.boolean().optional(),
})

export type PatchOrgFormValues = z.infer<typeof patchOrgFormSchema>

/** Full edit form (all fields required). */
export const orgEditFormSchema = z.object({
  name: z.string().trim().min(1, 'name is required').max(255, 'name is too long'),
  type: orgTypeField,
  slug: slugField,
  isHipaaCe: z.boolean(),
})

export type OrgEditFormValues = z.infer<typeof orgEditFormSchema>
