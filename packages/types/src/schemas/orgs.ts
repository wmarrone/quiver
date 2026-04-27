import { z } from 'zod'
import { nameField, orgTypeField, slugField } from './_fields.js'

/**
 * Create-organization form (admin UI / react-hook-form). Non-strict; optional slug is preprocessed.
 */
export const createOrgFormSchema = z.object({
  name: z.string().trim().min(1, 'name is required').max(255, 'name is too long'),
  type: orgTypeField,
  slug: z.preprocess((v) => (v === '' || v == null ? undefined : v), slugField.optional()),
  isHipaaCe: z.boolean().optional(),
})

export type CreateOrgFormValues = z.infer<typeof createOrgFormSchema>

/**
 * POST /api/orgs — strict; rejects unknown keys. Optional slug: empty string omitted.
 */
export const createOrgRequestSchema = z
  .object({
    name: nameField(255, 'name is required'),
    type: orgTypeField,
    slug: z.preprocess((v) => (v === '' || v == null ? undefined : v), slugField.optional()),
    isHipaaCe: z.boolean().optional(),
  })
  .strict()

/**
 * Partial org update / edit form — fields optional; aligns with platform admin edit UX.
 */
export const patchOrgFormSchema = z.object({
  name: nameField(255).optional(),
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

/**
 * PATCH /api/orgs — strict. At least one field required (including reactivation with `deactivatedAt: null`).
 */
export const patchOrgRequestSchema = z
  .object({
    name: nameField(255).optional(),
    type: orgTypeField.optional(),
    slug: slugField.optional(),
    isHipaaCe: z.boolean().optional(),
    deactivatedAt: z.literal(null).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })
