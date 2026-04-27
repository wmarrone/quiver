import {
  type JWTVerifyGetKey,
  type JSONWebKeySet,
  type JWTPayload,
  createLocalJWKSet,
  createRemoteJWKSet,
  errors as joseErrors,
  jwtVerify,
} from 'jose'
import {
  type VerifiedCognitoIdToken,
  MissingSubError,
  TokenAudienceError,
  TokenExpiredError,
  TokenUseError,
} from './types'

const REMOTE_JWKS_CACHE_MS = 10 * 60 * 1000

export function buildCognitoIssuerIdToken(region: string, userPoolId: string): string {
  return `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`
}

export function buildCognitoJwksUrl(region: string, userPoolId: string): string {
  return `${buildCognitoIssuerIdToken(region, userPoolId)}/.well-known/jwks.json`
}

/**
 * Verifies Cognito **ID tokens** (not access tokens) for the Managed Login flow.
 * @see docs/identity-and-auth-architecture.md §5.2
 */
export class CognitoIdTokenVerifier {
  private readonly getKey: JWTVerifyGetKey
  private readonly issuer: string
  private readonly audience: string
  private readonly clockTolerance: string = '5s'

  private constructor(issuer: string, audience: string, getKey: JWTVerifyGetKey) {
    this.issuer = issuer
    this.audience = audience
    this.getKey = getKey
  }

  /**
   * Production: fetches and caches remote JWKS (~`cacheMaxAge` in `jose`).
   */
  static forUserPool(options: {
    region: string
    userPoolId: string
    appClientId: string
  }): CognitoIdTokenVerifier {
    const url = new URL(buildCognitoJwksUrl(options.region, options.userPoolId))
    const jwks = createRemoteJWKSet(url, { cacheMaxAge: REMOTE_JWKS_CACHE_MS })
    return new CognitoIdTokenVerifier(
      buildCognitoIssuerIdToken(options.region, options.userPoolId),
      options.appClientId,
      jwks,
    )
  }

  /**
   * Unit tests: supply a public JWKS (e.g. from `generateKeyPair` + `exportJWK`).
   */
  static forTestJwks(options: {
    issuer: string
    audience: string
    jwks: JSONWebKeySet
  }): CognitoIdTokenVerifier {
    const jwks = createLocalJWKSet(options.jwks)
    return new CognitoIdTokenVerifier(options.issuer, options.audience, jwks)
  }

  /**
   * Tests that need `createRemoteJWKSet` behavior (e.g. JWKS refetch when `kid` rotates).
   * Supply a URL that your test doubles via `globalThis.fetch`.
   */
  static forTestRemoteJwksUrl(options: {
    issuer: string
    audience: string
    jwksUrl: string | URL
    cacheMaxAge?: number
    /** Set to `0` in tests so a missing `kid` can trigger an immediate JWKS refetch (rotation). */
    cooldownDuration?: number
  }): CognitoIdTokenVerifier {
    const jwks = createRemoteJWKSet(new URL(options.jwksUrl), {
      cacheMaxAge: options.cacheMaxAge ?? 0,
      ...(options.cooldownDuration !== undefined
        ? { cooldownDuration: options.cooldownDuration }
        : {}),
    })
    return new CognitoIdTokenVerifier(options.issuer, options.audience, jwks)
  }

  /**
   * Validates `iss`, `aud`, `exp`, `iat`, `token_use: id`, and `sub` (cognito_sub).
   */
  async verifyCognitoIdToken(idToken: string): Promise<VerifiedCognitoIdToken> {
    try {
      const { payload } = await jwtVerify(idToken, this.getKey, {
        issuer: this.issuer,
        audience: this.audience,
        clockTolerance: this.clockTolerance,
      })
      assertCognitoIdClaims(payload)
      return toVerified(payload)
    } catch (e) {
      rethrowJoseError(e)
    }
  }
}

export async function verifyCognitoIdToken(
  verifier: CognitoIdTokenVerifier,
  idToken: string,
): Promise<VerifiedCognitoIdToken> {
  return verifier.verifyCognitoIdToken(idToken)
}

function toVerified(payload: JWTPayload): VerifiedCognitoIdToken {
  const sub = payload.sub
  if (typeof sub !== 'string' || sub.length === 0) {
    throw new MissingSubError()
  }
  return {
    cognitoSub: sub,
    email: typeof payload['email'] === 'string' ? payload['email'] : undefined,
    email_verified:
      typeof payload['email_verified'] === 'boolean' ? payload['email_verified'] : undefined,
    claims: { ...payload } as Readonly<Record<string, unknown>>,
  }
}

function assertCognitoIdClaims(payload: JWTPayload): void {
  if (payload.token_use !== 'id') {
    throw new TokenUseError('id token must have token_use: id')
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
    throw new MissingSubError()
  }
}

function rethrowJoseError(e: unknown): never {
  if (e instanceof joseErrors.JWTClaimValidationFailed) {
    const c = (e as { code?: string }).code
    if (
      c === 'ERR_JWT_CLAIM_VALIDATION_FAILED' &&
      String(e.message).toLowerCase().includes('aud')
    ) {
      throw new TokenAudienceError(e.message)
    }
  }
  if (e instanceof joseErrors.JWTExpired) {
    throw new TokenExpiredError(e.message)
  }
  if (e instanceof TokenUseError || e instanceof MissingSubError) {
    throw e
  }
  if (e instanceof joseErrors.JWTInvalid) {
    if (e.code === 'ERR_JWT_EXPIRED' || (e as { message: string }).message?.includes('expired')) {
      throw new TokenExpiredError((e as Error).message)
    }
  }
  throw e
}
