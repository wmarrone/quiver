import { z } from 'zod'
import { TPA_FEE_ROLES } from '../tpaFeeRoles.js'

const tpaFeeRoleKeySchema = z.enum(TPA_FEE_ROLES.map((r) => r.key) as [string, ...string[]])

export const putCdrFeeMappingRequestSchema = z.object({
  description: z.string().min(1).max(255),
  feeRole: tpaFeeRoleKeySchema.nullable(),
})

export type PutCdrFeeMappingRequestInput = z.infer<typeof putCdrFeeMappingRequestSchema>
