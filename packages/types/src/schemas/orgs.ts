import { z } from 'zod'
import { EHR_SYSTEM_BY_CODE } from '../ehrSystems.js'
import { ORG_TYPE_BY_KEY } from '../orgTypes.js'
import { ORG_CREATION_SCENARIO_IDS, ORG_WIZARD_RELATED_ROLES } from '../orgWizard.js'
import { nameField, orgTypeField, slugField } from './_fields.js'

const PLATFORM_ORG_TYPE_CODE = ORG_TYPE_BY_KEY.get('platform')!.code
const SUPPORT_SERVICE_ORG_TYPE_CODE = ORG_TYPE_BY_KEY.get('support_service')!.code

const creatableOrgTypeField = orgTypeField.refine((n) => n !== PLATFORM_ORG_TYPE_CODE, {
  message: 'platform organization type is reserved and cannot be created this way',
})

const ehrSystemCodeField = z
  .number()
  .int()
  .refine((n) => EHR_SYSTEM_BY_CODE.has(n), {
    message: 'ehrSystem is not a known EHR system code',
  })

const optionalEhrSystemField = ehrSystemCodeField.optional()

const optionalEhrSystemFromRequest = z.preprocess((v) => {
  if (v === '' || v == null) return undefined
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isInteger(n) ? n : undefined
}, optionalEhrSystemField)

const optionalEhrPracticeIdFromRequest = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().trim().max(255).optional(),
)

/**
 * Create-organization form (admin UI / react-hook-form). Non-strict; optional slug is preprocessed.
 */
export const createOrgFormSchema = z.object({
  name: z.string().trim().min(1, 'name is required').max(255, 'name is too long'),
  type: creatableOrgTypeField,
  slug: z.union([slugField, z.literal('')]).optional(),
  isHipaaCe: z.boolean().optional(),
  ehrSystem: optionalEhrSystemField,
  ehrPracticeId: z.string().max(255).optional(),
  isPracticeGroup: z.boolean().optional(),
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
    ehrSystem: optionalEhrSystemFromRequest,
    ehrPracticeId: optionalEhrPracticeIdFromRequest,
    isPracticeGroup: z.boolean().optional(),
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
  ehrSystem: optionalEhrSystemField,
  ehrPracticeId: z.string().max(255).optional(),
  isPracticeGroup: z.boolean().optional(),
})

export type PatchOrgFormValues = z.infer<typeof patchOrgFormSchema>

/** Full edit form (all fields required). EHR binding is edited on the EHR connection panel. */
export const orgEditFormSchema = z.object({
  name: z.string().trim().min(1, 'name is required').max(255, 'name is too long'),
  type: orgTypeField,
  slug: slugField,
  isHipaaCe: z.boolean(),
  isPracticeGroup: z.boolean(),
})

export type OrgEditFormValues = z.infer<typeof orgEditFormSchema>

/** EHR system + practice id binding (admin EHR connection panel). */
export const ehrBindingFormSchema = z
  .object({
    ehrSystem: optionalEhrSystemField,
    ehrPracticeId: z.string().max(255),
  })
  .superRefine((v, ctx) => {
    const practiceId = v.ehrPracticeId.trim()
    if (v.ehrSystem != null && practiceId.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'EHR Practice ID is required when an EHR system is selected',
        path: ['ehrPracticeId'],
      })
    }
    if (v.ehrSystem == null && practiceId.length > 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Select an EHR system when providing an EHR Practice ID',
        path: ['ehrSystem'],
      })
    }
  })

export type EhrBindingFormValues = z.infer<typeof ehrBindingFormSchema>

/**
 * PATCH /api/orgs — strict. At least one field required (including reactivation with `deactivatedAt: null`).
 */
export const patchOrgRequestSchema = z
  .object({
    name: nameField(255).optional(),
    type: orgTypeField.optional(),
    slug: slugField.optional(),
    isHipaaCe: z.boolean().optional(),
    isPracticeGroup: z.boolean().optional(),
    deactivatedAt: z.literal(null).optional(),
    ehrSystem: z.union([ehrSystemCodeField, z.null()]).optional(),
    ehrPracticeId: z.union([z.string().trim().max(255), z.null()]).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required' })

export const accessFamiliesSchema = z
  .object({
    clinical: z.boolean(),
    financial: z.boolean(),
    operational: z.boolean(),
  })
  .strict()

const nestedCreateOrgSchema = createOrgRequestSchema
  .extend({
    accessFamilies: accessFamiliesSchema.optional(),
  })
  .strict()

const relatedExistingSchema = z
  .object({
    role: z.enum(ORG_WIZARD_RELATED_ROLES),
    orgSlug: slugField,
  })
  .strict()

const relatedCreateSchema = z
  .object({
    role: z.enum(ORG_WIZARD_RELATED_ROLES),
    create: nestedCreateOrgSchema,
  })
  .strict()

export const createOrgFromScenarioRelatedSchema = z.union([
  relatedExistingSchema,
  relatedCreateSchema,
])

/**
 * POST /api/orgs/from-scenario — transactional wizard create.
 * Investor cannot request clinical or operational families.
 * Support Service + clinical requires isHipaaBa.
 */
export const createOrgFromScenarioRequestSchema = z
  .object({
    scenarioId: z.enum(ORG_CREATION_SCENARIO_IDS),
    org: createOrgRequestSchema,
    accessFamilies: accessFamiliesSchema.optional(),
    related: z.array(createOrgFromScenarioRelatedSchema).max(50).optional(),
    isHipaaBa: z.boolean().optional(),
    parentOrgSlug: slugField.optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.scenarioId === 'investor') {
      if (v.accessFamilies?.clinical === true || v.accessFamilies?.operational === true) {
        ctx.addIssue({
          code: 'custom',
          message: 'Investor orgs cannot request clinical or operational access families.',
          path: ['accessFamilies'],
        })
      }
      if (v.isHipaaBa === true) {
        ctx.addIssue({
          code: 'custom',
          message: 'Stakeholder relationships cannot be marked as HIPAA business associate edges.',
          path: ['isHipaaBa'],
        })
      }
    }
    const clinicalOn =
      v.org.type === SUPPORT_SERVICE_ORG_TYPE_CODE && v.accessFamilies?.clinical === true
    if (clinicalOn && v.isHipaaBa !== true) {
      ctx.addIssue({
        code: 'custom',
        message: 'HIPAA BA is required when a Support Service org is granted clinical access.',
        path: ['isHipaaBa'],
      })
    }
    if (clinicalOn) {
      const hasClient = (v.related ?? []).some((r) => r.role === 'support_client')
      if (!hasClient) {
        ctx.addIssue({
          code: 'custom',
          message:
            'A Support Service org with clinical access needs at least one client organization.',
          path: ['related'],
        })
      }
    }
    const upward = (v.related ?? []).some(
      (r) => r.role === 'owning_network' || r.role === 'parent_network',
    )
    if (upward) {
      ctx.addIssue({
        code: 'custom',
        message:
          'A parent is attached with parentOrgSlug, not related owning_network or parent_network.',
        path: ['related'],
      })
    }
  })

export type CreateOrgFromScenarioRequestValues = z.infer<typeof createOrgFromScenarioRequestSchema>
