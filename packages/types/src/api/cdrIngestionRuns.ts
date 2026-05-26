export type CdrIngestionRunSummary = {
  slug: string
  status: string
  startedAt: string
  finishedAt: string | null
  recordsSeen: number
  recordsWritten: number
  recordsSkipped: number
  countsByKind: {
    clinic: number
    ehr_user: number
    patient: number
    patient_policy: number
  }
}

export type CdrIngestionRunListResponse = {
  items: CdrIngestionRunSummary[]
}
