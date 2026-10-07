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

/**
 * `RevokeToken` (refresh + access supported per Cognito).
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
  body.set('client_id', cred.clientId)
  body.set('token_type_hint', tokenTypeHint)
  if (cred.clientSecret) {
    body.set('client_secret', cred.clientSecret)
  }
  const res = await fetch(u, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })
  if (!res.ok) {
    const t = await res.text()
    throw new Error(`Cognito revoke failed: ${res.status} ${t}`)
  }
}
