import { SunoAuthError, SunoError } from '../../cdr/adapters/suno'

export type HarvestKindErrorRecord = {
  kind: string
  error: string
  requestUrl?: string
  requestParams?: Record<string, string>
  httpStatus?: number
  isAuthError?: boolean
}

export function harvestKindErrorFromException(kind: string, e: unknown): HarvestKindErrorRecord {
  const isSunoAuth = e instanceof SunoAuthError && (e.status === 401 || e.status === 403)
  const record: HarvestKindErrorRecord = {
    kind,
    error: isSunoAuth
      ? `Suno auth error (HTTP ${e.status})`
      : e instanceof Error
        ? e.message
        : String(e),
  }
  if (isSunoAuth) {
    record.httpStatus = e.status
    record.isAuthError = true
  }
  if (e instanceof SunoError && e.request != null) {
    record.requestUrl = e.request.url
    record.requestParams = e.request.params
  }
  return record
}
