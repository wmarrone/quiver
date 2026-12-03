/**
 * Read-only persistence port for Arrow Care unaided audiogram counseling results (QVR-224).
 * Every lookup takes `orgId` explicitly and reads projected `CdrPatientMeasure` rows only
 * (zero raw capture blob reads, zero writes, zero outbound dependencies).
 */

export interface UnaidedResultsVisitContext {
  patientId: number
  patientSlug: string
  visitId: string
  visitSlug: string
  visitDate: string | null
  timeZone: string
}

export interface UnaidedResultsAudiogramMeasureRow {
  id: string
  slug: string
  observedAt: Date | null
  noahSource: string
  data: Record<string, unknown>
}

export interface UnaidedResultsStore {
  resolveLiveVisit(
    orgId: number,
    patientSlug: string,
    visitSlug: string,
  ): Promise<UnaidedResultsVisitContext | null>

  listActiveAudiogramMeasures(
    orgId: number,
    patientId: number,
  ): Promise<UnaidedResultsAudiogramMeasureRow[]>
}
