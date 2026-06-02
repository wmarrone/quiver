import { z } from 'zod'

export const putBearerTokenSchema = z.object({
  bearerToken: z.string().min(16, 'Bearer token must be at least 16 characters'),
})

export type PutBearerTokenRequest = z.infer<typeof putBearerTokenSchema>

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
}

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
