import {
  createLocalJWKSet,
  errors as joseErrors,
  jwtVerify,
  type JSONWebKeySet,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose'
import { buildCognitoIssuerIdToken, sharedCognitoRemoteJwks } from './cognitoJwks'

export const ASSISTANT_READ_SCOPES = ['openid', 'quiver/api.read'] as const
export const ASSISTANT_READ_WRITE_SCOPES = [...ASSISTANT_READ_SCOPES, 'quiver/api.write'] as const

const CLOCK_TOLERANCE = '5s'

export type VerifiedAssistantAccessToken = {
  sub: string
  clientId: string
  originJti: string | null
  /** Seconds since epoch, when the token carries `iat`. */
  iat: number | null
  username: string
  scope: string
  /** True only for the exact read-and-write scope set. */
  write: boolean
}

export type AccessTokenFailureReason = 'bad_token' | 'wrong_client' | 'wrong_scope'

export class AccessTokenVerificationError extends Error {
  override readonly name = 'AccessTokenVerificationError'
  constructor(readonly reason: AccessTokenFailureReason) {
    super(reason)
  }
}

/**
 * Verifies Cognito **access** tokens for the assistant client.
 * Audience is not a claim on these tokens. The caller checks `client_id` and the exact scope set.
 */
export class CognitoAccessTokenVerifier {
  private constructor(
    private readonly issuer: string,
    private readonly assistantClientId: string,
    private readonly getKey: JWTVerifyGetKey,
  ) {}

  static forUserPool(options: {
    region: string
    userPoolId: string
    assistantClientId: string
  }): CognitoAccessTokenVerifier {
    return new CognitoAccessTokenVerifier(
      buildCognitoIssuerIdToken(options.region, options.userPoolId),
      options.assistantClientId,
      sharedCognitoRemoteJwks(options.region, options.userPoolId),
    )
  }

  static forTestJwks(options: {
    issuer: string
    assistantClientId: string
    jwks: JSONWebKeySet
  }): CognitoAccessTokenVerifier {
    return new CognitoAccessTokenVerifier(
      options.issuer,
      options.assistantClientId,
      createLocalJWKSet(options.jwks),
    )
  }

  async verify(accessToken: string): Promise<VerifiedAssistantAccessToken> {
    let payload: JWTPayload
    try {
      const verified = await jwtVerify(accessToken, this.getKey, {
        issuer: this.issuer,
        algorithms: ['RS256'],
        clockTolerance: CLOCK_TOLERANCE,
      })
      payload = verified.payload
    } catch (e) {
      if (e instanceof AccessTokenVerificationError) throw e
      if (e instanceof joseErrors.JWTExpired || e instanceof joseErrors.JWTClaimValidationFailed) {
        throw new AccessTokenVerificationError('bad_token')
      }
      if (e instanceof joseErrors.JOSEError || e instanceof joseErrors.JWTInvalid) {
        throw new AccessTokenVerificationError('bad_token')
      }
      throw new AccessTokenVerificationError('bad_token')
    }
    if (payload.token_use !== 'access') {
      throw new AccessTokenVerificationError('bad_token')
    }
    const clientId = payload['client_id']
    if (
      typeof clientId !== 'string' ||
      clientId.length === 0 ||
      clientId !== this.assistantClientId
    ) {
      throw new AccessTokenVerificationError('wrong_client')
    }
    const scope = typeof payload['scope'] === 'string' ? payload['scope'] : ''
    if (!exactAssistantScope(scope)) {
      throw new AccessTokenVerificationError('wrong_scope')
    }
    const sub = payload.sub
    if (typeof sub !== 'string' || sub.length === 0) {
      throw new AccessTokenVerificationError('bad_token')
    }
    const usernameClaim = payload['username']
    const cognitoUsername = payload['cognito:username']
    const username =
      typeof usernameClaim === 'string' && usernameClaim.length > 0
        ? usernameClaim
        : typeof cognitoUsername === 'string' && cognitoUsername.length > 0
          ? cognitoUsername
          : sub
    const origin = payload['origin_jti']
    return {
      sub,
      clientId,
      originJti: typeof origin === 'string' && origin.length > 0 ? origin : null,
      iat: typeof payload.iat === 'number' ? payload.iat : null,
      username,
      scope,
      write: assistantScopeAllowsWrite(scope),
    }
  }
}

function scopeMatches(scope: string, expected: readonly string[]): boolean {
  const parts = scope.split(' ').filter((part) => part.length > 0)
  if (parts.length !== expected.length) return false
  const set = new Set(parts)
  return expected.every((part) => set.has(part))
}

/** Exactly the read set, or exactly the read-and-write set. Anything else is wrong. */
export function exactAssistantScope(scope: string): boolean {
  return scopeMatches(scope, ASSISTANT_READ_SCOPES) || assistantScopeAllowsWrite(scope)
}

export function assistantScopeAllowsWrite(scope: string): boolean {
  return scopeMatches(scope, ASSISTANT_READ_WRITE_SCOPES)
}
