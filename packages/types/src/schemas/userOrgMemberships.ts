import { z } from 'zod'
import type { NonclinicalScopeKey } from '../nonclinicalScopes.js'
import { nonclinicalScopeField, operatingUnitSlugsField } from './users.js'

function refineUnitsNeedSlugs(
  v: { nonclinicalScope?: NonclinicalScopeKey; operatingUnitSlugs?: string[] },
  ctx: z.RefinementCtx,
): void {
  if (v.nonclinicalScope === 'units' && (v.operatingUnitSlugs == null || v.operatingUnitSlugs.length === 0)) {
    ctx.addIssue({
      code: 'custom',
      message: 'operatingUnitSlugs is required when nonclinicalScope is units',
      path: ['operatingUnitSlugs'],
    })
  }
}

export const setActiveOrgRequestSchema = z.object({
  orgSlug: z.string().min(1).max(24),
})

export const createUserOrgMembershipRequestSchema = z
  .object({
    orgSlug: z.string().min(1).max(64),
    isAdmin: z.boolean().optional(),
    isProvider: z.boolean().optional(),
    nonclinicalScope: nonclinicalScopeField.optional(),
    operatingUnitSlugs: operatingUnitSlugsField.optional(),
  })
  .superRefine(refineUnitsNeedSlugs)

export const patchUserOrgMembershipRequestSchema = z
  .object({
    isAdmin: z.boolean().optional(),
    isProvider: z.boolean().optional(),
    nonclinicalScope: nonclinicalScopeField.optional(),
    operatingUnitSlugs: operatingUnitSlugsField.optional(),
  })
  .superRefine(refineUnitsNeedSlugs)
