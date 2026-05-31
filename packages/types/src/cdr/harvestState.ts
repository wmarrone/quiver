import { z } from 'zod'

export const appointmentsHarvestStateSchema = z.object({
  backfillFromMoment: z.string().nullable(),
  forwardThroughMoment: z.string().nullable(),
  backfillCompletedAt: z.string().nullable(),
})

export type AppointmentsHarvestState = z.infer<typeof appointmentsHarvestStateSchema>

export const patientMeasuresHarvestStateSchema = z.object({
  nextPatientId: z.number().nullable(),
  fullPassCompletedAt: z.string().nullable(),
  lastSessionDateByPatientEhrId: z.record(z.string(), z.string()).optional(),
})

export type PatientMeasuresHarvestState = z.infer<typeof patientMeasuresHarvestStateSchema>

/** Passthrough JSON shape; sibling keys (e.g. future `patients`) are preserved on read/write. */
export type HarvestState = {
  appointments?: AppointmentsHarvestState
  patientMeasures?: PatientMeasuresHarvestState
} & Record<string, unknown>

const harvestStateSchema = z
  .object({
    appointments: appointmentsHarvestStateSchema.optional(),
    patientMeasures: patientMeasuresHarvestStateSchema.optional(),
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
