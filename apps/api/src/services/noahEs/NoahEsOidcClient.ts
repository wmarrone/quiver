import { createRemoteJWKSet } from 'jose'
import type { SecretsLoader } from '../secrets/SecretsLoader'
import { allowlistedHttpsUrl } from './allowlist'
import { loadNoahEsClientMaterial } from './NoahEsPlatformSecret'
import { verifyNoahEsIdToken } from './verifyNoahEsIdToken'

export type NoahEsAuthorizeUrlInput = {
  state: string
  nonce: string
  codeChallenge: string
  redirectUri: string
}

export type NoahEsCodeExchangeInput = {
  code: string
  codeVerifier: string
  redirectUri: string
}

export type NoahEsVerifiedIdentity = {
  tenantId: string
  apiBaseUrl: string
}

/** HIMSA IdP port. Controllers and the state machine call this, not fetch. */
export interface NoahEsOidcClientPort {
  buildAuthorizeUrl(input: NoahEsAuthorizeUrlInput): Promise<string>
  exchangeCode(input: NoahEsCodeExchangeInput): Promise<{ idToken: string; accessToken: string }>
  verifyIdToken(idToken: string): Promise<NoahEsVerifiedIdentity>
}

export type NoahEsOidcClientOptions = {
  secrets: SecretsLoader
  envName: string
  issuer: string
  jwksUrl: string
  authorizeUrl: string
  tokenUrl: string
  idpHosts: readonly string[]
}

/**
 * Production OIDC adapter. Client id and secret come from SecretsLoader only.
 */
export class NoahEsOidcClient implements NoahEsOidcClientPort {
  private jwks: ReturnType<typeof createRemoteJWKSet> | null = null
  private jwksUrlLoaded: string | null = null

  constructor(private readonly options: NoahEsOidcClientOptions) {}

  async buildAuthorizeUrl(input: NoahEsAuthorizeUrlInput): Promise<string> {
    const allowed = allowlistedHttpsUrl(this.options.authorizeUrl, this.options.idpHosts)
    if (allowed == null) {
      throw new Error('NOAH ES authorize URL is not allowlisted')
    }
    const material = await loadNoahEsClientMaterial(this.options.secrets, this.options.envName)
    const url = new URL(allowed.toString())
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('client_id', material.clientId)
    url.searchParams.set('redirect_uri', input.redirectUri)
    url.searchParams.set('scope', 'openid')
    url.searchParams.set('state', input.state)
    url.searchParams.set('nonce', input.nonce)
    url.searchParams.set('code_challenge', input.codeChallenge)
    url.searchParams.set('code_challenge_method', 'S256')
    return url.toString()
  }

  async exchangeCode(
    input: NoahEsCodeExchangeInput,
  ): Promise<{ idToken: string; accessToken: string }> {
    const tokenUrl = allowlistedHttpsUrl(this.options.tokenUrl, this.options.idpHosts)
    if (tokenUrl == null) {
      throw new Error('NOAH ES token URL is not allowlisted')
    }
    const material = await loadNoahEsClientMaterial(this.options.secrets, this.options.envName)
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: input.code,
      redirect_uri: input.redirectUri,
      client_id: material.clientId,
      client_secret: material.clientSecret,
      code_verifier: input.codeVerifier,
    })
    const response = await fetch(tokenUrl.toString(), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body,
    })
    if (!response.ok) {
      throw new Error('NOAH ES code exchange failed')
    }
    const json = (await response.json()) as { id_token?: unknown; access_token?: unknown }
    if (typeof json.id_token !== 'string' || typeof json.access_token !== 'string') {
      throw new Error('NOAH ES code exchange returned no tokens')
    }
    return { idToken: json.id_token, accessToken: json.access_token }
  }

  async verifyIdToken(idToken: string): Promise<NoahEsVerifiedIdentity> {
    const issuer = this.options.issuer.trim()
    const jwksUrl = this.options.jwksUrl.trim()
    if (issuer.length === 0 || jwksUrl.length === 0) {
      throw new Error('NOAH ES id_token issuer is not configured')
    }
    const material = await loadNoahEsClientMaterial(this.options.secrets, this.options.envName)
    if (this.jwks == null || this.jwksUrlLoaded !== jwksUrl) {
      const jwksUri = await resolveJwksUri(jwksUrl)
      this.jwks = createRemoteJWKSet(new URL(jwksUri))
      this.jwksUrlLoaded = jwksUrl
    }
    return verifyNoahEsIdToken(idToken, {
      issuer,
      audience: material.clientId,
      jwks: this.jwks,
    })
  }
}

async function resolveJwksUri(configured: string): Promise<string> {
  if (!configured.includes('openid-configuration')) {
    return configured
  }
  const response = await fetch(configured, { headers: { accept: 'application/json' } })
  if (!response.ok) {
    throw new Error('NOAH ES OIDC discovery failed')
  }
  const doc = (await response.json()) as { jwks_uri?: unknown }
  if (typeof doc.jwks_uri !== 'string' || doc.jwks_uri.length === 0) {
    throw new Error('NOAH ES OIDC discovery has no jwks_uri')
  }
  return doc.jwks_uri
}
