import { randomUUID } from 'node:crypto'
import { NoahEsClientCredentialsRejected, NoahEsUpstreamError } from './NoahEsApiClient'

/** Stable numeric order HIMSA documents for patient search. */
export const NOAH_ES_PATIENT_SORT_COLUMN = 'Patient.LegacyPatientId'

export const NOAH_ES_HARVEST_PAGE_SIZE = 100

/** Public data as HIMSA XML (format 500) inside legacyData for non-audiogram actions. */
export const NOAH_ES_ACTION_DATA_FMT = 500

/** Native Format 502 XML for audiograms (preserves AdditionalMaskingPoint and SpeechPointStatus). */
export const NOAH_ES_AUDIOGRAM_DATA_FMT = 502

/** HIMSA Noah DataTypeCode for Audiogram actions. */
export const NOAH_ES_AUDIOGRAM_DATA_TYPE_CODE = 1

export function noahEsActionDataFmt(dataTypeCode?: number | null): number {
  return dataTypeCode === NOAH_ES_AUDIOGRAM_DATA_TYPE_CODE
    ? NOAH_ES_AUDIOGRAM_DATA_FMT
    : NOAH_ES_ACTION_DATA_FMT
}

const MAX_ATTEMPTS = 3

/** One hung HIMSA call must not wait on undici's default. */
export const NOAH_ES_HARVEST_REQUEST_TIMEOUT_MS = 30_000

/** One Retry-After header cannot hold the run for an hour. */
export const NOAH_ES_RETRY_AFTER_CAP_MS = 60_000

export type NoahEsHarvestExchangeResult = { kind: 'ok'; body: unknown } | { kind: 'forbidden' }

/**
 * Idempotency key for one patient-search page. Deterministic from the run slug
 * and skip so a retry of the same page is the same HIMSA operation.
 */
export function noahEsHarvestIdempotencyKey(runSlug: string, skip: number): string {
  const key = `noah-es-harvest-${runSlug}-skip-${skip}`
  return key.length >= 30 ? key : key.padEnd(30, '0')
}

export function noahEsPatientSearchUrl(
  apiBaseUrl: string,
  tenantId: string,
  skip: number,
  take: number,
): string {
  const base = apiBaseUrl.replace(/\/$/, '')
  return `${base}/${tenantId}/api/Patients/advanced-search?skip=${skip}&take=${take}`
}

export function noahEsPatientSearchBody(): {
  order: Array<{ columnName: string; isDescending: boolean }>
} {
  return { order: [{ columnName: NOAH_ES_PATIENT_SORT_COLUMN, isDescending: false }] }
}

export function noahEsSessionListUrl(
  apiBaseUrl: string,
  tenantId: string,
  patientId: string,
  skip: number,
  take: number,
): string {
  const base = apiBaseUrl.replace(/\/$/, '')
  return `${base}/${tenantId}/api/Patients/${patientId}/session?skip=${skip}&take=${take}`
}

export function noahEsActionListUrl(
  apiBaseUrl: string,
  tenantId: string,
  patientId: string,
  sessionId: string,
  skip: number,
  take: number,
): string {
  const base = apiBaseUrl.replace(/\/$/, '')
  return `${base}/${tenantId}/api/Patients/${patientId}/${sessionId}/action?skip=${skip}&take=${take}`
}

/**
 * EventSubscriptions collection (QA swagger). POST requires X-Idempotent-ID.
 * PUT on one subscription requires If-Match with the ETag from its GET.
 */
export function noahEsEventSubscriptionCollectionUrl(apiBaseUrl: string, tenantId: string): string {
  const base = apiBaseUrl.replace(/\/$/, '')
  return `${base}/${tenantId}/api/EventSubscriptions`
}

export function noahEsEventSubscriptionUrl(
  apiBaseUrl: string,
  tenantId: string,
  subscriptionId: string,
): string {
  return `${noahEsEventSubscriptionCollectionUrl(apiBaseUrl, tenantId)}/${subscriptionId}`
}

/** HIMSA requires X-Idempotent-ID of at least 30 characters on the subscription POST. */
export function noahEsEventSubscriptionIdempotencyKey(): string {
  return `noah-es-event-subscription-${randomUUID()}`
}

export function noahEsEventSubscriptionByNameUrl(
  apiBaseUrl: string,
  tenantId: string,
  name: string,
): string {
  return `${noahEsEventSubscriptionCollectionUrl(apiBaseUrl, tenantId)}/ByName/${encodeURIComponent(name)}`
}

export function noahEsActionUrl(
  apiBaseUrl: string,
  tenantId: string,
  patientId: string,
  sessionId: string,
  actionId: string,
  dataFmt: number = NOAH_ES_ACTION_DATA_FMT,
): string {
  const base = apiBaseUrl.replace(/\/$/, '')
  return `${base}/${tenantId}/api/Patients/${patientId}/${sessionId}/action/${actionId}?dataFmt=${dataFmt}`
}

/** A JSON array, or an object whose `items` array is the page. */
export function readNoahEsPageItems(body: unknown): unknown[] | null {
  if (Array.isArray(body)) return body
  if (body == null || typeof body !== 'object') return null
  const record = body as Record<string, unknown>
  if (Array.isArray(record.items)) return record.items
  if (Array.isArray(record.Items)) return record.Items
  return null
}

export function readNoahEsGuid(row: unknown, keys: readonly string[]): string | null {
  if (row == null || typeof row !== 'object' || Array.isArray(row)) return null
  const record = row as Record<string, unknown>
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  }
  return null
}

export function readNoahEsDataTypeCode(row: unknown): number | null {
  if (row == null || typeof row !== 'object' || Array.isArray(row)) return null
  const record = row as Record<string, unknown>
  for (const key of ['dataTypeCode', 'DataTypeCode']) {
    const value = record[key]
    if (typeof value === 'number' && Number.isInteger(value)) return value
    if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value)
  }
  return null
}

function retryAfterMs(response: Response, attempt: number): number {
  let ms = 500 * 2 ** attempt
  const header = response.headers.get('retry-after')
  if (header != null) {
    const seconds = Number(header)
    if (Number.isFinite(seconds) && seconds >= 0) {
      ms = seconds * 1000
    } else {
      const when = Date.parse(header)
      if (Number.isFinite(when)) ms = Math.max(0, when - Date.now())
    }
  }
  return Math.min(ms, NOAH_ES_RETRY_AFTER_CAP_MS)
}

/**
 * One HIMSA call. 401 always rejects credentials. 403 rejects credentials only
 * when `credentialsOnForbidden` is set (token and the patient list). 429, 5xx,
 * and a transport failure retry a limited number of times. Retry-After is
 * honored and capped.
 */
export async function noahEsHarvestExchange(opts: {
  send: () => Promise<Response>
  credentialsOnForbidden: boolean
  sleep?: (ms: number) => Promise<void>
  maxAttempts?: number
}): Promise<NoahEsHarvestExchangeResult> {
  const sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  const maxAttempts = opts.maxAttempts ?? MAX_ATTEMPTS
  let lastStatus: number | null = null
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let response: Response
    try {
      response = await opts.send()
    } catch (err) {
      if (!(err instanceof NoahEsUpstreamError)) throw err
      lastStatus = err.status
      if (attempt + 1 < maxAttempts) {
        await sleep(500 * 2 ** attempt)
        continue
      }
      throw err
    }
    if (response.status === 401) {
      throw new NoahEsClientCredentialsRejected()
    }
    if (response.status === 403) {
      if (opts.credentialsOnForbidden) throw new NoahEsClientCredentialsRejected()
      return { kind: 'forbidden' }
    }
    if (response.status === 429 || response.status >= 500) {
      lastStatus = response.status
      if (attempt + 1 < maxAttempts) {
        await sleep(retryAfterMs(response, attempt))
        continue
      }
      throw new NoahEsUpstreamError(response.status)
    }
    if (!response.ok) {
      throw new NoahEsUpstreamError(response.status)
    }
    try {
      return { kind: 'ok', body: (await response.json()) as unknown }
    } catch (err) {
      if (err instanceof NoahEsUpstreamError) throw err
      throw new NoahEsUpstreamError(response.status, { cause: err })
    }
  }
  throw new NoahEsUpstreamError(lastStatus)
}
