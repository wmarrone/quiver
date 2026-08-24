import { z } from 'zod'

/** Request schema lives in `schemas/` per R4.5; re-exported here for callers of the API barrel. */
export {
  BEARER_TOKEN_MAX_BYTES,
  BEARER_TOKEN_MAX_LENGTH,
  putBearerTokenSchema,
  patchAutoSyncSchema,
  AUTO_SYNC_INTERVAL_MIN_MINUTES,
  AUTO_SYNC_INTERVAL_MAX_MINUTES,
  type PutBearerTokenRequest,
  type PatchAutoSyncRequest,
} from '../schemas/orgEhrConnections.js'

export type OrgEhrConnectionTestResponse = {
  status: 'success'
  practice: { id: string; name?: string }
}

export type OrgEhrConnectionCountsByKind = {
  clinic: number
  ehr_user: number
  appointment_type: number
  patient: number
  patient_policy: number
  visit: number
  device: number
  noah_clinical: number
  invoice: number
  line_item: number
  payment: number
}

export type IncrementalHarvestStateResponse = Partial<
  Record<
    'clinic' | 'ehr_user' | 'patient' | 'patient_policy' | 'visit' | 'device' | 'line_item',
    string | null
  >
>

export type AppointmentsHarvestStateResponse = {
  forwardThroughMoment: string | null
  backfillFromMoment: string | null
  backfillCompletedAt: string | null
  earliestBackfillEpoch: string
}

export type PatientMeasuresHarvestStateResponse = {
  nextPatientId: number | null
  fullPassCompletedAt: string | null
}

export type OrgEhrConnectionAutoSyncResponse = {
  enabled: boolean
  intervalMinutes: number | null
  effectiveIntervalMinutes: number
  nextDueAt: string | null
  pausedAt: string | null
  pauseReason: string | null
  lastScheduledSuccessAt: string | null
  lastScheduledFinishedAt: string | null
  /** True when auto-sync is enabled but last test is not success (token rotated). */
  retestRequired: boolean
}

export type OrgEhrConnectionResponse = {
  bearerTokenConfigured: boolean
  bearerTokenPreview: string | null
  bearerTokenRotatedAt: string | null
  lastTest: { at: string; status: string; error?: string } | null
  lastSync: {
    at: string
    status: string
    runSlug: string | null
    countsByKind: OrgEhrConnectionCountsByKind
  } | null
  appointmentsHarvestState: AppointmentsHarvestStateResponse | null
  patientMeasuresHarvestState: PatientMeasuresHarvestStateResponse | null
  /** Per-kind `updated_at__gte` watermarks from the last incremental sync. */
  incrementalHarvestState: IncrementalHarvestStateResponse | null
  autoSync: OrgEhrConnectionAutoSyncResponse | null
  /** True when this org currently has a `running` ingestion run. */
  ingestRunning: boolean
}

export const syncHarvestSchema = z.object({
  mode: z.enum(['incremental', 'full']).optional(),
})

export type SyncHarvestRequest = z.infer<typeof syncHarvestSchema>

export type OrgEhrConnectionSyncResponse = {
  runSlug: string
  /** Set for per-patient clinical sync — Suno list patient id used in the NOAH sessions URL. */
  patientEhrId?: string
}

export type OrgEhrConnectionImportBillingCsvResponse = {
  runSlug: string
}

export type OrgEhrConnectionImportPaymentsCsvResponse = {
  runSlug: string
}

export type OrgEhrConnectionImportNoahKbXmlResponse = {
  runSlug: string
}

/** ISO date (`YYYY-MM-DD`) or full ISO-8601 datetime for appointment range sync. */
export const syncAppointmentsFromSchema = z.object({
  fromMoment: z.string().min(1),
})

export type SyncAppointmentsFromRequest = z.infer<typeof syncAppointmentsFromSchema>
