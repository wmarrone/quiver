import { z } from 'zod'
import { ADJUSTMENT_TYPE_ROLES } from '../adjustmentTypeRoles.js'

const adjustmentTypeRoleSchema = z.enum(
  ADJUSTMENT_TYPE_ROLES.map((role) => role.key) as [string, ...string[]],
)

export const putCdrAdjustmentTypeMappingRequestSchema = z.object({
  adjustmentType: z.string().trim().min(1).max(64),
  role: adjustmentTypeRoleSchema,
})

export type PutCdrAdjustmentTypeMappingRequestInput = z.infer<
  typeof putCdrAdjustmentTypeMappingRequestSchema
>
