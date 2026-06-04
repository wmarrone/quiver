import { SunoError } from '../../cdr/adapters/suno'

export type HarvestKindErrorRecord = {
  kind: string
  error: string
  requestUrl?: string
  requestParams?: Record<string, string>
}

export function harvestKindErrorFromException(kind: string, e: unknown): HarvestKindErrorRecord {
  const record: HarvestKindErrorRecord = {
    kind,
    error: e instanceof Error ? e.message : String(e),
  }
  if (e instanceof SunoError && e.request != null) {
    record.requestUrl = e.request.url
    record.requestParams = e.request.params
  }
  return record
}
