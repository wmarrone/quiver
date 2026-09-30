import type { SecretsLoader } from '../secrets/SecretsLoader'
import { allowlistedHttpsUrl } from './allowlist'
import type { NoahEsAppConnectionRequestBody } from './buildNoahEsAppConnectionRequestBody'
import { loadNoahEsClientMaterial } from './NoahEsPlatformSecret'
import {
  NOAH_ES_HARVEST_REQUEST_TIMEOUT_MS,
  noahEsActionListUrl,
  noahEsActionUrl,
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
}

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
    const response = await himsaFetch(noahEsAppConnectionUrl(input.apiBaseUrl, input.tenantId), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
        accept: 'application/json',
        'X-Api-Version': '1.0',
        'X-Idempotent-ID': input.idempotencyKey,
      },
      body: JSON.stringify(input.body),
    })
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
    const response = await himsaFetch(noahEsAppConnectionUrl(input.apiBaseUrl, input.tenantId), {
      method: 'GET',
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: 'application/json',
        'X-Api-Version': '1.0',
      },
    })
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
      const response = await himsaFetch(noahEsPatientsUrl(input.apiBaseUrl, input.tenantId), {
        method: 'POST',
        headers: {
          ...(await this.jsonHeaders()),
          'content-type': 'application/json',
          'X-Idempotent-ID': noahEsPatientProbeIdempotencyKey(input.tenantId),
        },
        body: '{}',
      })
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

  /** Full action. dataFmt=500 asks HIMSA for public XML. */
  async getAction(input: {
    apiBaseUrl: string
    tenantId: string
    patientId: string
    sessionId: string
    actionId: string
  }): Promise<NoahEsHarvestActionResult> {
    const result = await this.harvestSend({
      url: noahEsActionUrl(
        input.apiBaseUrl,
        input.tenantId,
        input.patientId,
        input.sessionId,
        input.actionId,
      ),
      method: 'GET',
      credentialsOnForbidden: false,
    })
    if (result.kind === 'forbidden') return result
    return { kind: 'ok', body: result.body }
  }

  private async harvestPage(input: { url: string }): Promise<NoahEsHarvestPageResult> {
    const result = await this.harvestSend({
      url: input.url,
      method: 'GET',
      credentialsOnForbidden: false,
    })
    if (result.kind === 'forbidden') return result
    const items = readNoahEsPageItems(result.body)
    if (items == null) throw new NoahEsUpstreamError()
    return { kind: 'ok', items }
  }

  private async harvestSend(input: {
    url: string
    method: 'GET' | 'POST'
    idempotencyKey?: string
    body?: string
    credentialsOnForbidden: boolean
  }): Promise<{ kind: 'ok'; body: unknown } | { kind: 'forbidden' }> {
    try {
      return await noahEsHarvestExchange({
        credentialsOnForbidden: input.credentialsOnForbidden,
        send: async () => {
          const headers = await this.jsonHeaders()
          if (input.body != null) headers['content-type'] = 'application/json'
          if (input.idempotencyKey != null) headers['X-Idempotent-ID'] = input.idempotencyKey
          return himsaFetch(input.url, {
            method: input.method,
            headers,
            body: input.body,
            signal: AbortSignal.timeout(NOAH_ES_HARVEST_REQUEST_TIMEOUT_MS),
          })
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
    const response = await himsaFetch(tokenUrl.toString(), {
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

/** A dropped connection or a body that is not JSON is an upstream failure with no HTTP status. */
async function himsaFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch (err) {
    throw new NoahEsUpstreamError(null, { cause: err })
  }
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
