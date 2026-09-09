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

export const INCREMENTAL_HARVEST_KINDS = [
  'clinic',
  'ehr_user',
  'patient',
  'patient_policy',
  'visit',
  'device',
  'line_item',
] as const

export type IncrementalHarvestKind = (typeof INCREMENTAL_HARVEST_KINDS)[number]

export const incrementalKindStateSchema = z.object({
  updatedThrough: z.string().nullable(),
})

export type IncrementalKindState = z.infer<typeof incrementalKindStateSchema>

export type IncrementalHarvestState = Partial<Record<IncrementalHarvestKind, IncrementalKindState>>

export const POLICY_LIST_SOURCE_PRACTICE_WIDE = 'practice_wide' as const

export const policyListSourceSchema = z.enum([POLICY_LIST_SOURCE_PRACTICE_WIDE])

export type PolicyListSource = z.infer<typeof policyListSourceSchema>

/** Passthrough JSON shape; sibling keys (e.g. future `patients`) are preserved on read/write. */
export type HarvestState = {
  appointments?: AppointmentsHarvestState
  patientMeasures?: PatientMeasuresHarvestState
  incremental?: IncrementalHarvestState
  /** Canonical insurance-policy harvest is the practice-wide list once this is set. */
  policyListSource?: PolicyListSource
  /**
   * Suno patient EHR ids whose incremental nested `?patient=` fetch failed.
   * Retried on a later incremental tick; not a public client handle.
   */
  pendingNestedPolicyPatientEhrIds?: string[]
} & Record<string, unknown>

const incrementalHarvestStateSchema = z.record(z.string(), incrementalKindStateSchema).optional()

const harvestStateSchema = z
  .object({
    appointments: appointmentsHarvestStateSchema.optional(),
    patientMeasures: patientMeasuresHarvestStateSchema.optional(),
    incremental: incrementalHarvestStateSchema,
    policyListSource: z.preprocess(
      (value) => (value === POLICY_LIST_SOURCE_PRACTICE_WIDE ? value : undefined),
      policyListSourceSchema.optional(),
    ),
    pendingNestedPolicyPatientEhrIds: z.preprocess((value) => {
      if (!Array.isArray(value)) return undefined
      const ids = [
        ...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0)),
      ]
      return ids.length > 0 ? ids : undefined
    }, z.array(z.string()).optional()),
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
