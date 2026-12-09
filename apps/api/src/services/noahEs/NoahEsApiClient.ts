import type { SecretsLoader } from '../secrets/SecretsLoader'
import { allowlistedHttpsUrl } from './allowlist'
import type { NoahEsAppConnectionRequestBody } from './buildNoahEsAppConnectionRequestBody'
import { loadNoahEsClientMaterial } from './NoahEsPlatformSecret'
import {
  NOAH_ES_HARVEST_REQUEST_TIMEOUT_MS,
  noahEsActionListUrl,
  noahEsActionUrl,
  noahEsEventSubscriptionByNameUrl,
  noahEsEventSubscriptionCollectionUrl,
  noahEsEventSubscriptionIdempotencyKey,
  noahEsEventSubscriptionUrl,
  noahEsHarvestExchange,
  noahEsPatientSearchBody,
  noahEsPatientSearchUrl,
  noahEsSessionListUrl,
  readNoahEsPageItems,
} from './noahEsHarvestHttp'
import {
  patientDetailMatches,
  readNoahEsPatientList,
  type NoahEsPatientListRead,
} from './noahEsPatientRead'
import { noteNoahEsDeprecationHeaders, type NoahEsApiRoute } from './noahEsDeprecationHeaders'

export class NoahEsClientCredentialsRejected extends Error {
  readonly code = 'NOAH_ES_CLIENT_CREDENTIALS_REJECTED'
  constructor() {
    super('NOAH ES client-credentials call was rejected')
    this.name = 'NoahEsClientCredentialsRejected'
  }
}

export class NoahEsUpstreamError extends Error {
  readonly code = 'NOAH_ES_UPSTREAM'
  /** HTTP status when HIMSA answered. Null for a transport failure. */
  readonly status: number | null
  constructor(status: number | null = null, options?: { cause?: unknown }) {
    super(
      'NOAH ES upstream call failed',
      options?.cause !== undefined ? { cause: options.cause } : undefined,
    )
    this.name = 'NoahEsUpstreamError'
    this.status = status
  }
}

export type NoahEsAppConnectionResult = {
  appConnectionId: string
  appPortalUrl: string
}

export type NoahEsCurrentAccessResult = { status: 200; body: unknown } | { status: 404; body: null }

export type NoahEsPatientListResult = NoahEsPatientListRead | { kind: 'failed' }

export type NoahEsHarvestPageResult = { kind: 'ok'; items: unknown[] } | { kind: 'forbidden' }

export type NoahEsHarvestActionResult = { kind: 'ok'; body: unknown } | { kind: 'forbidden' }

/** HIMSA App Connection port. The caller passes a base URL it has already allowlisted. */
export interface NoahEsApiClientPort {
  appConnectionRequest(input: {
    apiBaseUrl: string
    tenantId: string
    body: NoahEsAppConnectionRequestBody
    idempotencyKey: string
  }): Promise<NoahEsAppConnectionResult>
  getCurrentDataAccess(input: {
    apiBaseUrl: string
    tenantId: string
  }): Promise<NoahEsCurrentAccessResult>
  listPatients(input: { apiBaseUrl: string; tenantId: string }): Promise<NoahEsPatientListResult>
  openPatient(input: { apiBaseUrl: string; tenantId: string; patientId: string }): Promise<boolean>
  /**
   * POST when `subscriptionId` is null, otherwise PUT. A 409 on POST adopts the
   * subscription that already carries `name`. A 404 on PUT throws status 404.
   */
  upsertEventSubscription?(input: {
    apiBaseUrl: string
    tenantId: string
    subscriptionId: string | null
    name: string
    body: Record<string, unknown>
  }): Promise<{ subscriptionId: string; endpointUrl: string | null }>
  deleteEventSubscription?(input: {
    apiBaseUrl: string
    tenantId: string
    subscriptionId: string
  }): Promise<void>
  readEventSubscription?(input: {
    apiBaseUrl: string
    tenantId: string
    subscriptionId: string
  }): Promise<{ found: boolean; endpointUrl: string | null }>
  fetchEventResource?(url: string): Promise<NoahEsEventFetchResult>
}

export type NoahEsEventFetchResult =
  | { kind: 'ok'; body: unknown }
  | { kind: 'forbidden' }
  | { kind: 'token_rejected' }
  | { kind: 'retryable'; retryAfterMs: number | null }
  | { kind: 'rejected' }

type CachedToken = { token: string; expiresAtMs: number }

/**
 * Production API adapter. Client credentials are cached in memory for their stated lifetime
 * and are never written to the database. Client material is loaded only through SecretsLoader.
 */
export class NoahEsApiClient implements NoahEsApiClientPort {
  private clientCredentials: CachedToken | null = null

  constructor(
    private readonly options: {
      secrets: SecretsLoader
      envName: string
      target: string
      tokenUrl: string
      tokenHosts: readonly string[]
    },
  ) {}

  async appConnectionRequest(input: {
    apiBaseUrl: string
    tenantId: string
    body: NoahEsAppConnectionRequestBody
    idempotencyKey: string
  }): Promise<NoahEsAppConnectionResult> {
    const accessToken = await this.bearer()
    const response = await himsaFetch(
      noahEsAppConnectionUrl(input.apiBaseUrl, input.tenantId),
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
          accept: 'application/json',
          'X-Api-Version': '1.0',
          'X-Idempotent-ID': input.idempotencyKey,
        },
        body: JSON.stringify(input.body),
      },
      'app-connection',
      this.options.target,
    )
    if (response.status === 401 || response.status === 403) {
      this.clientCredentials = null
      throw new NoahEsClientCredentialsRejected()
    }
    if (!response.ok) {
      throw new NoahEsUpstreamError(response.status)
    }
    const parsed = readNoahEsAppConnectionResponse(await himsaJson(response))
    if (parsed == null) {
      throw new NoahEsUpstreamError()
    }
    return parsed
  }

  async getCurrentDataAccess(input: {
    apiBaseUrl: string
    tenantId: string
  }): Promise<NoahEsCurrentAccessResult> {
    const accessToken = await this.bearer()
    const response = await himsaFetch(
      noahEsAppConnectionUrl(input.apiBaseUrl, input.tenantId),
      {
        method: 'GET',
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: 'application/json',
          'X-Api-Version': '1.0',
        },
      },
      'app-connection',
      this.options.target,
    )
    if (response.status === 404) {
      return { status: 404, body: null }
    }
    if (response.status === 401 || response.status === 403) {
      this.clientCredentials = null
      throw new NoahEsClientCredentialsRejected()
    }
    if (!response.ok) {
      throw new NoahEsUpstreamError(response.status)
    }
    return { status: 200, body: await himsaJson(response) }
  }

  async listPatients(input: {
    apiBaseUrl: string
    tenantId: string
  }): Promise<NoahEsPatientListResult> {
    try {
      const response = await himsaFetch(
        noahEsPatientsUrl(input.apiBaseUrl, input.tenantId),
        {
          method: 'POST',
          headers: {
            ...(await this.jsonHeaders()),
            'content-type': 'application/json',
            'X-Idempotent-ID': noahEsPatientProbeIdempotencyKey(input.tenantId),
          },
          body: '{}',
        },
        'patients',
        this.options.target,
      )
      if (response.status === 401 || response.status === 403) {
        this.clientCredentials = null
        return { kind: 'failed' }
      }
      if (!response.ok) {
        return { kind: 'failed' }
      }
      return readNoahEsPatientList(await himsaJson(response))
    } catch {
      return { kind: 'failed' }
    }
  }

  async openPatient(input: {
    apiBaseUrl: string
    tenantId: string
    patientId: string
  }): Promise<boolean> {
    try {
      const response = await himsaFetch(
        noahEsPatientUrl(input.apiBaseUrl, input.tenantId, input.patientId),
        { method: 'GET', headers: await this.jsonHeaders() },
        'patients',
        this.options.target,
      )
      if (response.status === 401 || response.status === 403) {
        this.clientCredentials = null
        return false
      }
      if (!response.ok) {
        return false
      }
      return patientDetailMatches(await himsaJson(response), input.patientId)
    } catch {
      return false
    }
  }

  /**
   * One advanced-search page. The body is the full chart. 401 and 403 reject
   * credentials and are not turned into an empty list.
   */
  async searchPatientPage(input: {
    apiBaseUrl: string
    tenantId: string
    skip: number
    take: number
    idempotencyKey: string
  }): Promise<unknown[]> {
    const page = await this.harvestSend({
      url: noahEsPatientSearchUrl(input.apiBaseUrl, input.tenantId, input.skip, input.take),
      method: 'POST',
      route: 'patients',
      idempotencyKey: input.idempotencyKey,
      body: JSON.stringify(noahEsPatientSearchBody()),
      credentialsOnForbidden: true,
    })
    if (page.kind !== 'ok') {
      throw new NoahEsClientCredentialsRejected()
    }
    const items = readNoahEsPageItems(page.body)
    if (items == null) throw new NoahEsUpstreamError()
    return items
  }

  /** Session ids for one patient. A 403 is this chart only. */
  async listSessionPage(input: {
    apiBaseUrl: string
    tenantId: string
    patientId: string
    skip: number
    take: number
  }): Promise<NoahEsHarvestPageResult> {
    return this.harvestPage({
      route: 'sessions',
      url: noahEsSessionListUrl(
        input.apiBaseUrl,
        input.tenantId,
        input.patientId,
        input.skip,
        input.take,
      ),
    })
  }

  /** Action ids for one session. Public and private data are null on this list. */
  async listActionPage(input: {
    apiBaseUrl: string
    tenantId: string
    patientId: string
    sessionId: string
    skip: number
    take: number
  }): Promise<NoahEsHarvestPageResult> {
    return this.harvestPage({
      route: 'actions',
      url: noahEsActionListUrl(
        input.apiBaseUrl,
        input.tenantId,
        input.patientId,
        input.sessionId,
        input.skip,
        input.take,
      ),
    })
  }

  /** Full action. Uses dataFmt=502 for audiograms and dataFmt=500 for other action types. */
  async getAction(input: {
    apiBaseUrl: string
    tenantId: string
    patientId: string
    sessionId: string
    actionId: string
    dataFmt?: number
  }): Promise<NoahEsHarvestActionResult> {
    const result = await this.harvestSend({
      url: noahEsActionUrl(
        input.apiBaseUrl,
        input.tenantId,
        input.patientId,
        input.sessionId,
        input.actionId,
        input.dataFmt,
      ),
      method: 'GET',
      route: 'actions',
      credentialsOnForbidden: false,
    })
    if (result.kind === 'forbidden') return result
    return { kind: 'ok', body: result.body }
  }

  async upsertEventSubscription(input: {
    apiBaseUrl: string
    tenantId: string
    subscriptionId: string | null
    name: string
    body: Record<string, unknown>
  }): Promise<{ subscriptionId: string; endpointUrl: string | null }> {
    if (input.subscriptionId != null) {
      return this.putEventSubscription({ ...input, subscriptionId: input.subscriptionId })
    }
    try {
      const result = await this.harvestSend({
        url: noahEsEventSubscriptionCollectionUrl(input.apiBaseUrl, input.tenantId),
        method: 'POST',
        route: 'event-subscription',
        body: JSON.stringify(input.body),
        idempotencyKey: noahEsEventSubscriptionIdempotencyKey(),
        credentialsOnForbidden: true,
      })
      if (result.kind === 'forbidden') throw new NoahEsClientCredentialsRejected()
      return readSubscriptionResult(result.body, null)
    } catch (err) {
      if (!(err instanceof NoahEsUpstreamError) || err.status !== 409) throw err
      const existingId = await this.findEventSubscriptionIdByName(input)
      if (existingId == null) throw err
      return this.putEventSubscription({ ...input, subscriptionId: existingId })
    }
  }

  private async putEventSubscription(input: {
    apiBaseUrl: string
    tenantId: string
    subscriptionId: string
    body: Record<string, unknown>
  }): Promise<{ subscriptionId: string; endpointUrl: string | null }> {
    const url = noahEsEventSubscriptionUrl(input.apiBaseUrl, input.tenantId, input.subscriptionId)
    const headers = await this.jsonHeaders()
    const current = await himsaFetch(
      url,
      { method: 'GET', headers, redirect: 'manual' },
      'event-subscription',
      this.options.target,
    )
    if (current.status === 401 || current.status === 403) {
      throw new NoahEsClientCredentialsRejected()
    }
    if (!current.ok) throw new NoahEsUpstreamError(current.status)
    const etag = current.headers.get('etag')
    if (etag == null || etag.length === 0) throw new NoahEsUpstreamError(current.status)
    const result = await this.harvestSend({
      url,
      method: 'PUT',
      route: 'event-subscription',
      body: JSON.stringify({ ...input.body, eventSubscriptionId: input.subscriptionId }),
      headers: { 'If-Match': etag },
      credentialsOnForbidden: true,
    })
    if (result.kind === 'forbidden') throw new NoahEsClientCredentialsRejected()
    return readSubscriptionResult(result.body, input.subscriptionId)
  }

  private async findEventSubscriptionIdByName(input: {
    apiBaseUrl: string
    tenantId: string
    name: string
  }): Promise<string | null> {
    const headers = await this.jsonHeaders()
    const response = await himsaFetch(
      noahEsEventSubscriptionByNameUrl(input.apiBaseUrl, input.tenantId, input.name),
      { method: 'GET', headers, redirect: 'manual' },
      'event-subscription',
      this.options.target,
    )
    if (response.status === 404) return null
    if (response.status === 401 || response.status === 403) {
      throw new NoahEsClientCredentialsRejected()
    }
    if (!response.ok) throw new NoahEsUpstreamError(response.status)
    return readSubscriptionResult(await himsaJson(response), null).subscriptionId
  }

  async deleteEventSubscription(input: {
    apiBaseUrl: string
    tenantId: string
    subscriptionId: string
  }): Promise<void> {
    const headers = await this.jsonHeaders()
    const response = await himsaFetch(
      noahEsEventSubscriptionUrl(input.apiBaseUrl, input.tenantId, input.subscriptionId),
      { method: 'DELETE', headers, redirect: 'manual' },
      'event-subscription',
      this.options.target,
    )
    if (response.status === 404) return
    if (response.status === 401 || response.status === 403) {
      throw new NoahEsClientCredentialsRejected()
    }
    if (!response.ok) throw new NoahEsUpstreamError(response.status)
  }

  async readEventSubscription(input: {
    apiBaseUrl: string
    tenantId: string
    subscriptionId: string
  }): Promise<{ found: boolean; endpointUrl: string | null }> {
    const headers = await this.jsonHeaders()
    const response = await himsaFetch(
      noahEsEventSubscriptionUrl(input.apiBaseUrl, input.tenantId, input.subscriptionId),
      { method: 'GET', headers, redirect: 'manual' },
      'event-subscription',
      this.options.target,
    )
    if (response.status === 404) return { found: false, endpointUrl: null }
    if (response.status === 401 || response.status === 403) {
      throw new NoahEsClientCredentialsRejected()
    }
    if (!response.ok) throw new NoahEsUpstreamError(response.status)
    const body = await himsaJson(response)
    return { found: true, endpointUrl: readEndpoint(body) }
  }

  async fetchEventResource(url: string): Promise<NoahEsEventFetchResult> {
    let response: Response
    try {
      const headers = await this.jsonHeaders()
      response = await himsaFetch(
        url,
        {
          method: 'GET',
          headers,
          redirect: 'manual',
          signal: AbortSignal.timeout(NOAH_ES_HARVEST_REQUEST_TIMEOUT_MS),
        },
        'event-resource',
        this.options.target,
      )
    } catch {
      return { kind: 'retryable', retryAfterMs: null }
    }
    if (response.status >= 300 && response.status < 400) return { kind: 'rejected' }
    if (response.status === 401) return { kind: 'token_rejected' }
    if (response.status === 403) return { kind: 'forbidden' }
    if (response.status === 429 || response.status >= 500) {
      return { kind: 'retryable', retryAfterMs: retryAfterHeaderMs(response) }
    }
    if (!response.ok) return { kind: 'rejected' }
    try {
      return { kind: 'ok', body: await himsaJson(response) }
    } catch {
      return { kind: 'retryable', retryAfterMs: null }
    }
  }

  private async harvestPage(input: {
    url: string
    route: NoahEsApiRoute
  }): Promise<NoahEsHarvestPageResult> {
    const result = await this.harvestSend({
      url: input.url,
      method: 'GET',
      route: input.route,
      credentialsOnForbidden: false,
    })
    if (result.kind === 'forbidden') return result
    const items = readNoahEsPageItems(result.body)
    if (items == null) throw new NoahEsUpstreamError()
    return { kind: 'ok', items }
  }

  private async harvestSend(input: {
    url: string
    method: 'GET' | 'POST' | 'PUT'
    route: NoahEsApiRoute
    idempotencyKey?: string
    body?: string
    headers?: Record<string, string>
    credentialsOnForbidden: boolean
  }): Promise<{ kind: 'ok'; body: unknown } | { kind: 'forbidden' }> {
    try {
      return await noahEsHarvestExchange({
        credentialsOnForbidden: input.credentialsOnForbidden,
        send: async () => {
          const headers = { ...(await this.jsonHeaders()), ...input.headers }
          if (input.body != null) headers['content-type'] = 'application/json'
          if (input.idempotencyKey != null) headers['X-Idempotent-ID'] = input.idempotencyKey
          return himsaFetch(
            input.url,
            {
              method: input.method,
              headers,
              body: input.body,
              signal: AbortSignal.timeout(NOAH_ES_HARVEST_REQUEST_TIMEOUT_MS),
            },
            input.route,
            this.options.target,
          )
        },
      })
    } catch (err) {
      if (err instanceof NoahEsClientCredentialsRejected) {
        this.clientCredentials = null
      }
      throw err
    }
  }

  private async jsonHeaders(): Promise<Record<string, string>> {
    return {
      authorization: `Bearer ${await this.bearer()}`,
      accept: 'application/json',
      'X-Api-Version': '1.0',
    }
  }

  private async bearer(): Promise<string> {
    const tokenUrl = allowlistedHttpsUrl(this.options.tokenUrl, this.options.tokenHosts)
    if (tokenUrl == null) {
      throw new NoahEsUpstreamError()
    }
    const now = Date.now()
    if (this.clientCredentials != null && this.clientCredentials.expiresAtMs > now + 30_000) {
      return this.clientCredentials.token
    }
    const material = await loadNoahEsClientMaterial(
      this.options.secrets,
      this.options.envName,
      this.options.target,
    )
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      scope: 'noah.cloud.app.api',
      client_id: material.clientId,
      client_secret: material.clientSecret,
    })
    const response = await himsaTransport(tokenUrl.toString(), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body,
    })
    if (response.status === 401 || response.status === 403) {
      throw new NoahEsClientCredentialsRejected()
    }
    if (!response.ok) {
      throw new NoahEsUpstreamError()
    }
    const json = (await himsaJson(response)) as { access_token?: unknown; expires_in?: unknown }
    if (typeof json.access_token !== 'string' || json.access_token.length === 0) {
      throw new NoahEsUpstreamError()
    }
    const expiresIn = typeof json.expires_in === 'number' ? json.expires_in : 300
    this.clientCredentials = {
      token: json.access_token,
      expiresAtMs: now + expiresIn * 1000,
    }
    return json.access_token
  }
}

function readEndpoint(body: unknown): string | null {
  if (body == null || typeof body !== 'object') return null
  const record = body as Record<string, unknown>
  const url = record.eventNotificationEndpointUrl ?? record.EventNotificationEndpointUrl
  return typeof url === 'string' && url.length > 0 ? url : null
}

function readSubscriptionResult(
  body: unknown,
  fallbackId: string | null,
): { subscriptionId: string; endpointUrl: string | null } {
  const record = body != null && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const id =
    stringValue(record.eventSubscriptionId) ?? stringValue(record.EventSubscriptionId) ?? fallbackId
  if (id == null) throw new NoahEsUpstreamError()
  return { subscriptionId: id, endpointUrl: readEndpoint(body) }
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function retryAfterHeaderMs(response: Response): number | null {
  const raw = response.headers.get('retry-after')
  if (raw == null) return null
  const seconds = Number(raw)
  if (!Number.isFinite(seconds) || seconds < 0) return null
  return Math.min(seconds * 1000, 60_000)
}

/** A dropped connection or a body that is not JSON is an upstream failure with no HTTP status. */
async function himsaTransport(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch (err) {
    throw new NoahEsUpstreamError(null, { cause: err })
  }
}

async function himsaFetch(
  url: string,
  init: RequestInit,
  route: NoahEsApiRoute,
  target: string,
): Promise<Response> {
  const response = await himsaTransport(url, init)
  noteNoahEsDeprecationHeaders(response, { route, target })
  return response
}

async function himsaJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch (err) {
    throw new NoahEsUpstreamError(null, { cause: err })
  }
}

/**
 * Patient list. Swagger has no GET on the Patients collection.
 * POST advanced-search with an empty body is the documented open list.
 */
export function noahEsPatientsUrl(apiBaseUrl: string, tenantId: string): string {
  const base = apiBaseUrl.replace(/\/$/, '')
  return `${base}/${tenantId}/api/Patients/advanced-search?skip=0&take=100`
}

/** Chart read. GET /Patients/{id}; there is no collection GET. */
export function noahEsPatientUrl(apiBaseUrl: string, tenantId: string, patientId: string): string {
  const base = apiBaseUrl.replace(/\/$/, '')
  return `${base}/${tenantId}/api/Patients/${patientId}`
}

/** HIMSA requires X-Idempotent-ID of at least 30 characters on the search POST. */
export function noahEsPatientProbeIdempotencyKey(tenantId: string, now = Date.now()): string {
  return `noah-es-patient-probe-${tenantId}-${now}`
}

/** HIMSA App Connection collection. GET is GetCurrentDataAccess. POST is CreateOrUpdate. */
export function noahEsAppConnectionUrl(apiBaseUrl: string, tenantId: string): string {
  const base = apiBaseUrl.replace(/\/$/, '')
  return `${base}/${tenantId}/api/AppConnection`
}

/** Portal redirect uses appPortalUrl only. currentUserCanApproveRequests is not a failure. */
export function readNoahEsAppConnectionResponse(json: unknown): NoahEsAppConnectionResult | null {
  if (json == null || typeof json !== 'object') {
    return null
  }
  const record = json as Record<string, unknown>
  const appConnectionId = stringField(record, 'appConnectionId', 'AppConnectionId')
  const appPortalUrl = stringField(record, 'appPortalUrl', 'AppPortalUrl')
  if (appConnectionId == null || appPortalUrl == null) {
    return null
  }
  return { appConnectionId, appPortalUrl }
}

function stringField(json: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = json[key]
    if (typeof value === 'string' && value.length > 0) {
      return value
    }
  }
  return null
}
