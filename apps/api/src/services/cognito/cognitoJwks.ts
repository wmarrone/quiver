import { createRemoteJWKSet, type JWTVerifyGetKey } from 'jose'

const REMOTE_JWKS_CACHE_MS = 10 * 60 * 1000

const remoteByPool = new Map<string, JWTVerifyGetKey>()

export function buildCognitoIssuerIdToken(region: string, userPoolId: string): string {
  return `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`
}

export function buildCognitoJwksUrl(region: string, userPoolId: string): string {
  return `${buildCognitoIssuerIdToken(region, userPoolId)}/.well-known/jwks.json`
}

/**
 * One remote JWKS cache per user pool. ID-token and access-token verifiers share it.
 */
export function sharedCognitoRemoteJwks(region: string, userPoolId: string): JWTVerifyGetKey {
  const key = `${region}\n${userPoolId}`
  const existing = remoteByPool.get(key)
  if (existing != null) return existing
  const jwks = createRemoteJWKSet(new URL(buildCognitoJwksUrl(region, userPoolId)), {
    cacheMaxAge: REMOTE_JWKS_CACHE_MS,
  })
  remoteByPool.set(key, jwks)
  return jwks
}

/** Test hook. Production callers do not clear this. */
export function clearSharedCognitoJwksForTests(): void {
  remoteByPool.clear()
}
