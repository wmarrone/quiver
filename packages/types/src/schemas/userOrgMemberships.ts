import { z } from 'zod'

export const setActiveOrgRequestSchema = z.object({
  orgSlug: z.string().min(1).max(64),
})

export const createUserOrgMembershipRequestSchema = z.object({
  orgSlug: z.string().min(1).max(64),
  isAdmin: z.boolean().optional(),
  isProvider: z.boolean().optional(),
})

export const patchUserOrgMembershipRequestSchema = z.object({
  isAdmin: z.boolean().optional(),
  isProvider: z.boolean().optional(),
})
