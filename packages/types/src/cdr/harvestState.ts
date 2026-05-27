import { z } from 'zod'

export const appointmentsHarvestStateSchema = z.object({
  backfillFromMoment: z.string().nullable(),
  forwardThroughMoment: z.string().nullable(),
  backfillCompletedAt: z.string().nullable(),
})

export type AppointmentsHarvestState = z.infer<typeof appointmentsHarvestStateSchema>

/** Passthrough JSON shape; sibling keys (e.g. future `patients`) are preserved on read/write. */
export type HarvestState = {
  appointments?: AppointmentsHarvestState
} & Record<string, unknown>

const harvestStateSchema = z
  .object({
    appointments: appointmentsHarvestStateSchema.optional(),
  })
  .passthrough()

export type AppointmentWindowResult = {
  from: string
  to: string
  phase: 'forward' | 'backward' | 'range'
  seen: number
  written: number
  status: 'ok' | 'failed'
  error?: string
}

export { harvestStateSchema }
