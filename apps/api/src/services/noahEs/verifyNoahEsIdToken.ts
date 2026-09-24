import { jwtVerify, type JWTVerifyGetKey } from 'jose'
import { digestsEqual, hmacSha256, tokenMaterial } from './tokenCrypto'

export class NoahEsIdTokenError extends Error {
  readonly code = 'NOAH_ES_ID_TOKEN'
  constructor(reason: 'unconfigured' | 'rejected' | 'claims') {
    super('NOAH ES id_token was not accepted')
    this.name = 'NoahEsIdTokenError'
    this.reason = reason
  }
  readonly reason: 'unconfigured' | 'rejected' | 'claims'
}

/**
 * Verify signature, iss, aud, and exp before any claim is read.
 * Empty issuer or a missing JWKS fails closed and does not call `jwks`.
 */
export async function verifyNoahEsIdToken(
  idToken: string,
  opts: {
    issuer: string
    audience: string
    jwks: JWTVerifyGetKey | null
    clockToleranceSeconds?: number
    /** When set, the id_token nonce claim must HMAC to this digest. */
    nonce?: { pepper: string; expectedHash: Buffer }
  },
): Promise<{ tenantId: string; apiBaseUrl: string }> {
  if (opts.issuer.length === 0 || opts.jwks == null || opts.audience.length === 0) {
    throw new NoahEsIdTokenError('unconfigured')
  }
  let payload: Record<string, unknown>
  try {
    const verified = await jwtVerify(idToken, opts.jwks, {
      issuer: opts.issuer,
      audience: opts.audience,
      clockTolerance: opts.clockToleranceSeconds ?? 60,
    })
    payload = verified.payload as Record<string, unknown>
  } catch {
    throw new NoahEsIdTokenError('rejected')
  }
  if (opts.nonce != null) {
    const claim = typeof payload.nonce === 'string' ? payload.nonce : ''
    const digest = hmacSha256(opts.nonce.pepper, tokenMaterial(claim))
    if (!digestsEqual(digest, opts.nonce.expectedHash)) {
      throw new NoahEsIdTokenError('claims')
    }
  }
  const tenantId = payload.tenantid
  const api = payload.api
  if (typeof tenantId !== 'string' || tenantId.length === 0) {
    throw new NoahEsIdTokenError('claims')
  }
  if (typeof api !== 'string' || api.length === 0) {
    throw new NoahEsIdTokenError('claims')
  }
  return { tenantId, apiBaseUrl: api }
}
