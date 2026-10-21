import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
} from '@aws-sdk/client-cognito-identity-provider'
import { getAwsRegion, getCognitoOAuthBaseUrl } from '../../config/env'
import { cognitoSecretHash } from './cognitoSecretHash'

export type TokenEndpointSuccess = {
  idToken: string
  accessToken: string
  refreshToken: string
}

type CognitoAppClientCredentials = { clientId: string; clientSecret: string | null }

/**
 * Exchanges a Cognito hosted UI / managed login `authorization_code` for tokens.
 */
export async function exchangeAuthorizationCode(
  code: string,
  redirectUri: string,
  cred: CognitoAppClientCredentials,
  codeVerifier?: string,
): Promise<TokenEndpointSuccess> {
  const base = getCognitoOAuthBaseUrl()
  const u = new URL(`${base}/oauth2/token`)
  const body = new URLSearchParams()
  body.set('grant_type', 'authorization_code')
  body.set('code', code)
  body.set('client_id', cred.clientId)
  body.set('redirect_uri', redirectUri)
  if (cred.clientSecret) {
    body.set('client_secret', cred.clientSecret)
  }
  if (codeVerifier != null && codeVerifier.length > 0) {
    body.set('code_verifier', codeVerifier)
  }
  const res = await fetch(u, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })
  if (!res.ok) {
    const t = await res.text()
    throw new Error(`Cognito token endpoint failed: ${res.status} ${t}`)
  }
  const json = (await res.json()) as {
    id_token: string
    access_token: string
    refresh_token: string
  }
  if (!json.id_token || !json.access_token || !json.refresh_token) {
    throw new Error('Cognito token response missing id_token, access_token, or refresh_token')
  }
  return {
    idToken: json.id_token,
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
  }
}

/**
 * `REFRESH_TOKEN_AUTH` for rotating Cognito-issued session tokens.
 */
export async function refreshWithRefreshToken(
  refreshToken: string,
  cred: CognitoAppClientCredentials,
  cognitoUsername: string,
): Promise<TokenEndpointSuccess> {
  const client = new CognitoIdentityProviderClient({ region: getAwsRegion() })
  const p: Record<string, string> = {
    REFRESH_TOKEN: refreshToken,
  }
  if (cred.clientSecret) {
    p.SECRET_HASH = cognitoSecretHash(cognitoUsername, cred.clientId, cred.clientSecret)
  }
  const out = await client.send(
    new InitiateAuthCommand({
      ClientId: cred.clientId,
      AuthFlow: 'REFRESH_TOKEN_AUTH',
      AuthParameters: p,
    }),
  )
  const auth = out.AuthenticationResult
  if (auth == null || !auth.IdToken || !auth.AccessToken) {
    throw new Error('InitiateAuth did not return tokens')
  }
  return {
    idToken: auth.IdToken,
    accessToken: auth.AccessToken,
    refreshToken: auth.RefreshToken ?? refreshToken,
  }
}

/** Cognito `/oauth2/revoke` refused. `code` is the OAuth `error` field when Cognito sent one. */
export class CognitoRevokeError extends Error {
  override readonly name = 'CognitoRevokeError'
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`Cognito revoke failed: ${status}${code == null ? '' : ` ${code}`}`)
  }
}

async function oauthErrorCode(res: Response): Promise<string | null> {
  try {
    const parsed: unknown = JSON.parse(await res.text())
    if (parsed != null && typeof parsed === 'object' && 'error' in parsed) {
      return typeof parsed.error === 'string' ? parsed.error : null
    }
  } catch {
    // Not JSON.
  }
  return null
}

/**
 * Cognito `/oauth2/revoke`. A client with a secret must authenticate with HTTP Basic;
 * Cognito answers `401 invalid_client` to a secret in the form body, unlike the token
 * endpoint. An already revoked or invalid token returns 200, so a throw is always a
 * request, credential, or availability problem, never a dead token.
 */
export async function revokeRefreshToken(
  refreshToken: string,
  cred: CognitoAppClientCredentials,
  tokenTypeHint: 'refresh_token' | 'access_token' = 'refresh_token',
): Promise<void> {
  const base = getCognitoOAuthBaseUrl()
  const u = new URL(`${base}/oauth2/revoke`)
  const body = new URLSearchParams()
  body.set('token', refreshToken)
  body.set('token_type_hint', tokenTypeHint)
  const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' }
  if (cred.clientSecret) {
    const basic = Buffer.from(`${cred.clientId}:${cred.clientSecret}`).toString('base64')
    headers.Authorization = `Basic ${basic}`
  } else {
    body.set('client_id', cred.clientId)
  }
  const res = await fetch(u, { method: 'POST', headers, body: body.toString() })
  if (!res.ok) {
    throw new CognitoRevokeError(res.status, await oauthErrorCode(res))
  }
}
