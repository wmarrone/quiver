import { z } from 'zod'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '../relationshipContexts.js'
import {
  queryPositiveIntFor,
  queryRelationshipContext,
  relationshipContextField,
} from './_fields.js'

const STAKEHOLDER_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

const jsonObject = z.custom<Record<string, unknown>>(
  (val) => val !== null && typeof val === 'object' && !Array.isArray(val),
  { message: 'metadata must be a JSON object' },
)

/**
 * Strips other query keys; coerces `source` / `target` / `context` from string when present.
 * Output field names match `parseOrgRelationshipListQuery` (`sourceOrgId`, `targetOrgId`, `context`).
 */
export const orgRelationshipListQuerySchema = z
  .object({
    source: queryPositiveIntFor('source').optional(),
    target: queryPositiveIntFor('target').optional(),
    context: queryRelationshipContext.optional(),
    includeDeactivated: z.union([z.boolean(), z.string()]).optional(),
  })
  .transform((q) => {
    const out: {
      sourceOrgId?: number
      targetOrgId?: number
      context?: number
      includeDeactivated?: boolean
    } = {}
    if (q.source != null) {
      out.sourceOrgId = q.source
    }
    if (q.target != null) {
      out.targetOrgId = q.target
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
 * POST /api/org-relationships — strict.
 */
export const createOrgRelationshipRequestSchema = z
  .object({
    sourceOrgId: z
      .number()
      .int('sourceOrgId must be a positive integer')
      .positive('sourceOrgId must be a positive integer'),
    targetOrgId: z
      .number()
      .int('targetOrgId must be a positive integer')
      .positive('targetOrgId must be a positive integer'),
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
