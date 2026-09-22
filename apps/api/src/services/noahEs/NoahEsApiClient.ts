import type { SecretsLoader } from '../secrets/SecretsLoader'
import type { NoahEsAppConnectionRequestBody } from './buildNoahEsAppConnectionRequestBody'
import { loadNoahEsClientMaterial } from './NoahEsPlatformSecret'

export class NoahEsClientCredentialsRejected extends Error {
  readonly code = 'NOAH_ES_CLIENT_CREDENTIALS_REJECTED'
  constructor() {
    super('NOAH ES client-credentials call was rejected')
    this.name = 'NoahEsClientCredentialsRejected'
  }
}

export class NoahEsUpstreamError extends Error {
  readonly code = 'NOAH_ES_UPSTREAM'
  constructor() {
    super('NOAH ES upstream call failed')
    this.name = 'NoahEsUpstreamError'
  }
}

export type NoahEsAppConnectionAuthorization =
  | { kind: 'client_credentials' }
  | { kind: 'interactive'; accessToken: string }

export type NoahEsAppConnectionResult = {
  appConnectionId: string
  appPortalUrl: string
}

export type NoahEsCurrentAccessResult = { status: 200; body: unknown } | { status: 404; body: null }

/** HIMSA App Connection port. The caller passes a base URL it has already allowlisted. */
export interface NoahEsApiClientPort {
  appConnectionRequest(input: {
    apiBaseUrl: string
    tenantId: string
    body: NoahEsAppConnectionRequestBody
    authorization: NoahEsAppConnectionAuthorization
  }): Promise<NoahEsAppConnectionResult>
  getCurrentDataAccess(input: {
    apiBaseUrl: string
    tenantId: string
  }): Promise<NoahEsCurrentAccessResult>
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
      tokenUrl: string
    },
  ) {}

  async appConnectionRequest(input: {
    apiBaseUrl: string
    tenantId: string
    body: NoahEsAppConnectionRequestBody
    authorization: NoahEsAppConnectionAuthorization
  }): Promise<NoahEsAppConnectionResult> {
    const accessToken = await this.bearer(input.authorization)
    const response = await fetch(
      appConnectionUrl(input.apiBaseUrl, input.tenantId, 'AppConnectionRequest'),
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(input.body),
      },
    )
    if (response.status === 401 || response.status === 403) {
      if (input.authorization.kind === 'client_credentials') {
        this.clientCredentials = null
      }
      throw new NoahEsClientCredentialsRejected()
    }
    if (!response.ok) {
      throw new NoahEsUpstreamError()
    }
    const json = (await response.json()) as Record<string, unknown>
    const appConnectionId = stringField(json, 'appConnectionId', 'AppConnectionId')
    const appPortalUrl = stringField(json, 'appPortalUrl', 'AppPortalUrl')
    if (appConnectionId == null || appPortalUrl == null) {
      throw new NoahEsUpstreamError()
    }
    return { appConnectionId, appPortalUrl }
  }

  async getCurrentDataAccess(input: {
    apiBaseUrl: string
    tenantId: string
  }): Promise<NoahEsCurrentAccessResult> {
    const accessToken = await this.bearer({ kind: 'client_credentials' })
    const response = await fetch(
      appConnectionUrl(input.apiBaseUrl, input.tenantId, 'GetCurrentDataAccess'),
      {
        method: 'GET',
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: 'application/json',
        },
      },
    )
    if (response.status === 404) {
      return { status: 404, body: null }
    }
    if (response.status === 401 || response.status === 403) {
      this.clientCredentials = null
      throw new NoahEsClientCredentialsRejected()
    }
    if (!response.ok) {
      throw new NoahEsUpstreamError()
    }
    return { status: 200, body: await response.json() }
  }

  private async bearer(authorization: NoahEsAppConnectionAuthorization): Promise<string> {
    if (authorization.kind === 'interactive') {
      return authorization.accessToken
    }
    const now = Date.now()
    if (this.clientCredentials != null && this.clientCredentials.expiresAtMs > now + 30_000) {
      return this.clientCredentials.token
    }
    const material = await loadNoahEsClientMaterial(this.options.secrets, this.options.envName)
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      scope: 'noah.cloud.app.api',
      client_id: material.clientId,
      client_secret: material.clientSecret,
    })
    const response = await fetch(this.options.tokenUrl, {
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
    const json = (await response.json()) as { access_token?: unknown; expires_in?: unknown }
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

function appConnectionUrl(apiBaseUrl: string, tenantId: string, method: string): string {
  const base = apiBaseUrl.replace(/\/$/, '')
  return `${base}/${encodeURIComponent(tenantId)}/api/AppConnection/${method}`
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
