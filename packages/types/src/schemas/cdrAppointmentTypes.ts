import { z } from 'zod'
import { PAYER_CHANNELS } from '../payerChannels.js'
import { QUIVER_APPOINTMENT_TYPES } from '../quiverAppointmentTypes.js'

const quiverAppointmentTypeKeySchema = z.enum(
  QUIVER_APPOINTMENT_TYPES.map((t) => t.key) as [string, ...string[]],
)

const payerChannelKeySchema = z.enum(PAYER_CHANNELS.map((c) => c.key) as [string, ...string[]])

export const patchCdrAppointmentTypeMappingRequestSchema = z
  .object({
    quiverAppointmentTypeKey: quiverAppointmentTypeKeySchema.nullable().optional(),
    payerChannel: payerChannelKeySchema.nullable().optional(),
  })
  .refine(
    (body) => body.quiverAppointmentTypeKey !== undefined || body.payerChannel !== undefined,
    { message: 'At least one of quiverAppointmentTypeKey or payerChannel is required' },
  )

export type PatchCdrAppointmentTypeMappingRequestInput = z.infer<
  typeof patchCdrAppointmentTypeMappingRequestSchema
>
