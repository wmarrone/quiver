import { z } from 'zod'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '../relationshipContexts.js'
import { queryRelationshipContext, relationshipContextField, slugField } from './_fields.js'

const STAKEHOLDER_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

const jsonObject = z.custom<Record<string, unknown>>(
  (val) => val !== null && typeof val === 'object' && !Array.isArray(val),
  { message: 'metadata must be a JSON object' },
)

const querySlugField = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  slugField.optional(),
)

/**
 * Strips other query keys; parses `sourceOrgSlug` / `targetOrgSlug` / `context` / `includeDeactivated`.
 */
export const orgRelationshipListQuerySchema = z
  .object({
    sourceOrgSlug: querySlugField,
    targetOrgSlug: querySlugField,
    context: queryRelationshipContext.optional(),
    includeDeactivated: z.union([z.boolean(), z.string()]).optional(),
  })
  .transform((q) => {
    const out: {
      sourceOrgSlug?: string
      targetOrgSlug?: string
      context?: number
      includeDeactivated?: boolean
    } = {}
    if (q.sourceOrgSlug != null) {
      out.sourceOrgSlug = q.sourceOrgSlug.toLowerCase()
    }
    if (q.targetOrgSlug != null) {
      out.targetOrgSlug = q.targetOrgSlug.toLowerCase()
    }
    if (q.context != null) {
      out.context = q.context
    }
    if (q.includeDeactivated !== undefined) {
      if (typeof q.includeDeactivated === 'boolean') {
        out.includeDeactivated = q.includeDeactivated
      } else {
        const s = String(q.includeDeactivated).trim().toLowerCase()
        if (s.length > 0) {
          out.includeDeactivated = s === '1' || s === 'true'
        }
      }
    }
    return out
  })

const metadataPatch = z.union([
  z.custom<Record<string, unknown>>(
    (val) => val !== null && typeof val === 'object' && !Array.isArray(val),
    { message: 'metadata must be a JSON object or null' },
  ),
  z.null(),
])

/**
 * POST /api/org-relationships — strict, opaque org slugs only (R13).
 */
export const createOrgRelationshipRequestSchema = z
  .object({
    sourceOrgSlug: slugField.transform((s) => s.toLowerCase()),
    targetOrgSlug: slugField.transform((s) => s.toLowerCase()),
    context: relationshipContextField,
    isHipaaBa: z.boolean().optional(),
    metadata: z.union([jsonObject, z.null()]).optional(),
  })
  .strict()
  .refine((v) => v.context !== STAKEHOLDER_CONTEXT_CODE || v.isHipaaBa !== true, {
    message: 'Stakeholder relationships cannot be marked as HIPAA business associate edges',
    path: ['isHipaaBa'],
  })

/**
 * PATCH /api/org-relationships — strict; at least one of `isHipaaBa` or `metadata`.
 */
export const patchOrgRelationshipRequestSchema = z
  .object({
    isHipaaBa: z.boolean().optional(),
    metadata: metadataPatch.optional(),
  })
  .strict()
  .refine((v) => v.isHipaaBa !== undefined || v.metadata !== undefined, {
    message: 'At least one of isHipaaBa or metadata is required',
  })
