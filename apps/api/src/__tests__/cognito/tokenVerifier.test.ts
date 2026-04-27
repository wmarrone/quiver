import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { beforeEach, describe, expect, it } from 'vitest'
import { type JWK, type KeyLike, exportJWK, generateKeyPair, importJWK, SignJWT } from 'jose'
import { CognitoIdTokenVerifier, verifyCognitoIdToken } from '../../services/cognito/tokenVerifier'
import {
  MissingSubError,
  TokenAudienceError,
  TokenExpiredError,
  TokenUseError,
} from '../../services/cognito/types'

const region = 'us-east-2'
const pool = 'us-east-2_abc'
const issuer = `https://cognito-idp.${region}.amazonaws.com/${pool}`
const audience = '1a2b3c4d5e6f7g8h9i0j1k2m'

let pubJwk: JWK
let privJwk: JWK
let jwks: { keys: JWK[] }

async function getSigningKey(): Promise<KeyLike> {
  return (await importJWK({ ...privJwk, ...pubJwk, kid: pubJwk.kid! } as JWK)) as KeyLike
}

beforeEach(async () => {
  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true })
  privJwk = (await exportJWK(privateKey)) as JWK
  pubJwk = (await exportJWK(publicKey)) as JWK
  pubJwk.kid = 'k1'
  jwks = { keys: [pubJwk] }
})

describe('CognitoIdTokenVerifier', () => {
  it('valid id token returns cognito_sub and claims', async () => {
    const v = CognitoIdTokenVerifier.forTestJwks({ issuer, audience, jwks })
    const k = await getSigningKey()
    const token = await new SignJWT({ token_use: 'id', sub: 'cog|abc', email: 'a@b.com' })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(k)
    const out = await v.verifyCognitoIdToken(token)
    expect(out.cognitoSub).toBe('cog|abc')
    expect(out.email).toBe('a@b.com')
  })

  it('verifyCognitoIdToken(verifier, token) re-exports plan helper', async () => {
    const v = CognitoIdTokenVerifier.forTestJwks({ issuer, audience, jwks })
    const k = await getSigningKey()
    const token = await new SignJWT({ token_use: 'id', sub: 's' })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(k)
    const o = await verifyCognitoIdToken(v, token)
    expect(o.cognitoSub).toBe('s')
  })

  it('rejects expired token', async () => {
    const v = CognitoIdTokenVerifier.forTestJwks({ issuer, audience, jwks })
    const k = await getSigningKey()
    const token = await new SignJWT({ token_use: 'id', sub: 's' })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime(new Date(0))
      .sign(k)
    await expect(v.verifyCognitoIdToken(token)).rejects.toBeInstanceOf(TokenExpiredError)
  })

  it('rejects wrong audience', async () => {
    const v = CognitoIdTokenVerifier.forTestJwks({ issuer, audience, jwks })
    const k = await getSigningKey()
    const token = await new SignJWT({ token_use: 'id', sub: 's' })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(issuer)
      .setAudience('wrong-aud')
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(k)
    await expect(v.verifyCognitoIdToken(token)).rejects.toBeInstanceOf(TokenAudienceError)
  })

  it('rejects when sub is missing', async () => {
    const v = CognitoIdTokenVerifier.forTestJwks({ issuer, audience, jwks })
    const k = await getSigningKey()
    const token = await new SignJWT({ token_use: 'id' })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(k)
    const { decodeJwt } = await import('jose')
    const decoded = decodeJwt(token) as { sub?: string }
    expect(decoded.sub).toBeUndefined()
    await expect(v.verifyCognitoIdToken(token)).rejects.toBeInstanceOf(MissingSubError)
  })

  it('rejects token_use !== id', async () => {
    const v = CognitoIdTokenVerifier.forTestJwks({ issuer, audience, jwks })
    const k = await getSigningKey()
    const token = await new SignJWT({ token_use: 'access', sub: 's' })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(k)
    await expect(v.verifyCognitoIdToken(token)).rejects.toBeInstanceOf(TokenUseError)
  })

  it('remote JWKS: unknown kid triggers a second JWKS fetch (rotation)', async () => {
    const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true })
    const privJwk2 = (await exportJWK(privateKey)) as JWK
    const pubJwk2 = (await exportJWK(publicKey)) as JWK
    pubJwk2.kid = 'k2'
    const signingKey2 = (await importJWK({ ...privJwk2, ...pubJwk2, kid: 'k2' } as JWK)) as KeyLike

    let jwksHits = 0
    const srv = http.createServer((_req, res) => {
      jwksHits += 1
      const body =
        jwksHits === 1
          ? JSON.stringify({ keys: [pubJwk] })
          : JSON.stringify({ keys: [pubJwk, pubJwk2] })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(body)
    })
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve))
    const { port } = srv.address() as AddressInfo
    try {
      const v = CognitoIdTokenVerifier.forTestRemoteJwksUrl({
        issuer,
        audience,
        jwksUrl: `http://127.0.0.1:${port}/.well-known/jwks.json`,
        cacheMaxAge: 0,
        cooldownDuration: 0,
      })
      const token = await new SignJWT({ token_use: 'id', sub: 'rot-sub' })
        .setProtectedHeader({ alg: 'RS256', kid: 'k2' })
        .setIssuer(issuer)
        .setAudience(audience)
        .setIssuedAt()
        .setExpirationTime('2h')
        .sign(signingKey2)

      const out = await v.verifyCognitoIdToken(token)
      expect(out.cognitoSub).toBe('rot-sub')
      expect(jwksHits).toBeGreaterThanOrEqual(2)
    } finally {
      await new Promise<void>((resolve, reject) => srv.close((e) => (e ? reject(e) : resolve())))
    }
  })
})
