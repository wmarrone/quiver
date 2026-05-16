import { z } from 'zod'
import { ORG_TYPE_BY_KEY } from '../orgTypes.js'
import { nameField, orgTypeField, slugField } from './_fields.js'

const PLATFORM_ORG_TYPE_CODE = ORG_TYPE_BY_KEY.get('platform')!.code

const creatableOrgTypeField = orgTypeField.refine((n) => n !== PLATFORM_ORG_TYPE_CODE, {
  message: 'platform organization type is reserved and cannot be created this way',
})

/**
 * Create-organization form (admin UI / react-hook-form). Non-strict; optional slug is preprocessed.
 */
export const createOrgFormSchema = z.object({
  name: z.string().trim().min(1, 'name is required').max(255, 'name is too long'),
  type: creatableOrgTypeField,
  slug: z.union([slugField, z.literal('')]).optional(),
  isHipaaCe: z.boolean().optional(),
  representsPracticeBusiness: z.boolean().optional(),
})

export type CreateOrgFormValues = z.infer<typeof createOrgFormSchema>

/**
 * POST /api/orgs — strict; rejects unknown keys. Optional slug: empty string omitted.
 */
export const createOrgRequestSchema = z
  .object({
    name: nameField(255, 'name is required'),
    type: creatableOrgTypeField,
    slug: z.preprocess((v) => (v === '' || v == null ? undefined : v), slugField.optional()),
    isHipaaCe: z.boolean().optional(),
    representsPracticeBusiness: z.boolean().optional(),
  })
  .strict()

/**
 * Partial org update / edit form — fields optional; aligns with platform admin edit UX.
 */
export const patchOrgFormSchema = z.object({
  name: nameField(255).optional(),
  type: orgTypeField.optional(),
  slug: z.union([slugField, z.literal('')]).optional(),
  isHipaaCe: z.boolean().optional(),
  representsPracticeBusiness: z.boolean().optional(),
})

export type PatchOrgFormValues = z.infer<typeof patchOrgFormSchema>

/** Full edit form (all fields required). */
export const orgEditFormSchema = z.object({
  name: z.string().trim().min(1, 'name is required').max(255, 'name is too long'),
  type: orgTypeField,
  slug: slugField,
  isHipaaCe: z.boolean(),
  representsPracticeBusiness: z.boolean(),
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
    representsPracticeBusiness: z.boolean().optional(),
    deactivatedAt: z.literal(null).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })
