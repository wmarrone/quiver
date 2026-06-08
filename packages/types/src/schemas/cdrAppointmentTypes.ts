import { z } from 'zod'
import { QUIVER_APPOINTMENT_TYPES } from '../quiverAppointmentTypes.js'

const quiverAppointmentTypeKeySchema = z.enum(
  QUIVER_APPOINTMENT_TYPES.map((t) => t.key) as [string, ...string[]],
)

export const patchCdrAppointmentTypeMappingRequestSchema = z.object({
  quiverAppointmentTypeKey: quiverAppointmentTypeKeySchema.nullable(),
})

export type PatchCdrAppointmentTypeMappingRequestInput = z.infer<
  typeof patchCdrAppointmentTypeMappingRequestSchema
>
