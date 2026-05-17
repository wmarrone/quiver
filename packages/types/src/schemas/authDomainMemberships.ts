import { z } from 'zod'

export const createAuthDomainMembershipRequestSchema = z.object({
  orgSlug: z.string().min(1).max(24),
  jitEnabled: z.boolean().optional(),
  isPrimaryForJit: z.boolean().optional(),
})

export const patchAuthDomainMembershipRequestSchema = z.object({
  jitEnabled: z.boolean().optional(),
  isPrimaryForJit: z.boolean().optional(),
})
