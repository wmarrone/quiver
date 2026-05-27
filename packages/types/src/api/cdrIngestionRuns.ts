export type CdrIngestionRunKindError = {
  kind: string
  error: string
  /** Suno request path (origin + pathname) when the failure was an HTTP call. */
  requestUrl?: string
  requestParams?: Record<string, string>
}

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
  /** Present when status is `partial` or `failed` and a harvest phase threw. */
  kindErrors: CdrIngestionRunKindError[]
}

export type CdrIngestionRunListResponse = {
  items: CdrIngestionRunSummary[]
}
