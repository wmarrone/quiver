import { z } from 'zod'

export const sessionPrincipalSchema = z.object({
  id: z.number().int(),
  slug: z.string(),
  email: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  orgId: z.number().int(),
  orgSlug: z.string(),
  orgType: z.number().int(),
  isAdmin: z.boolean(),
  isProvider: z.boolean(),
  cognitoSub: z.string().nullable(),
  canAccessPhi: z.boolean(),
  phiElevated: z.boolean().optional(),
  homeUserId: z.number().int(),
  homeOrgId: z.number().int(),
  homeOrgType: z.number().int(),
  homeIsAdmin: z.boolean(),
  needsOrgSelection: z.boolean().optional(),
  operationalScopeOrgCount: z.number().int().optional(),
  isPracticeGroup: z.boolean().optional(),
  nonclinicalScopeKind: z.enum(['unrestricted', 'none', 'units']).optional(),
  operatingUnitSlugs: z.array(z.string()).optional(),
})

export const sessionImpersonationSchema = z.object({
  actorUserId: z.number().int(),
  actorEmail: z.string(),
  actingAsUserId: z.number().int(),
  actingAsEmail: z.string(),
})

export const sessionResponseSchema = z.object({
  principal: sessionPrincipalSchema,
  impersonation: sessionImpersonationSchema.nullable(),
  careVisitWorkspaceEnabled: z.boolean().optional(),
  patientIntakeViewEnabled: z.boolean().optional(),
})
