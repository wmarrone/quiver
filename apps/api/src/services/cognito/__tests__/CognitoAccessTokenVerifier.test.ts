import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose'
import { describe, expect, it } from 'vitest'
import {
  AccessTokenVerificationError,
  CognitoAccessTokenVerifier,
  exactAssistantScope,
} from '../CognitoAccessTokenVerifier'
import {
  buildCognitoIssuerIdToken,
  buildCognitoJwksUrl,
  clearSharedCognitoJwksForTests,
  sharedCognitoRemoteJwks,
} from '../cognitoJwks'

const ISSUER = 'https://cognito-idp.us-east-2.amazonaws.com/us-east-2_pool'
const CLIENT = 'assistant-client'

async function verifier() {
  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true })
  const pub = (await exportJWK(publicKey)) as JWK
  pub.kid = 'kid-1'
  pub.alg = 'RS256'
  pub.use = 'sig'
  return {
    privateKey,
    verifier: CognitoAccessTokenVerifier.forTestJwks({
      issuer: ISSUER,
      assistantClientId: CLIENT,
      jwks: { keys: [pub] },
    }),
    async token(claims: Record<string, unknown>, opts?: { issuer?: string; alg?: 'RS256' }) {
      return new SignJWT(claims)
        .setProtectedHeader({ alg: opts?.alg ?? 'RS256', kid: 'kid-1' })
        .setIssuer(opts?.issuer ?? ISSUER)
        .setSubject(typeof claims.sub === 'string' ? claims.sub : 'sub-1')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey)
    },
  }
}

describe('CognitoAccessTokenVerifier', () => {
  it('accepts an assistant access token and rejects the wrong client, scope, and token use', async () => {
    const env = await verifier()
    const ok = await env.verifier.verify(
      await env.token({
        token_use: 'access',
        client_id: CLIENT,
        scope: 'quiver/api.read openid',
        username: 'ada',
        origin_jti: 'origin-1',
        sub: 'sub-1',
      }),
    )
    expect(ok).toMatchObject({
      sub: 'sub-1',
      clientId: CLIENT,
      username: 'ada',
      originJti: 'origin-1',
    })
    await expect(
      env.verifier.verify(
        await env.token({
          token_use: 'id',
          client_id: CLIENT,
          scope: 'openid quiver/api.read',
          sub: 's',
        }),
      ),
    ).rejects.toMatchObject({ reason: 'bad_token' })
    await expect(
      env.verifier.verify(
        await env.token({
          token_use: 'access',
          client_id: 'spa',
          scope: 'openid quiver/api.read',
          sub: 's',
        }),
      ),
    ).rejects.toMatchObject({ reason: 'wrong_client' })
    await expect(
      env.verifier.verify(
        await env.token({
          token_use: 'access',
          client_id: CLIENT,
          scope: 'openid quiver/api.read aws.cognito.signin.user.admin',
          sub: 's',
        }),
      ),
    ).rejects.toMatchObject({ reason: 'wrong_scope' })
    await expect(env.verifier.verify('not-a-jwt')).rejects.toBeInstanceOf(
      AccessTokenVerificationError,
    )
    await expect(
      env.verifier.verify(
        await env.token({
          token_use: 'access',
          client_id: '',
          scope: 'openid quiver/api.read',
          sub: 's',
        }),
      ),
    ).rejects.toMatchObject({ reason: 'wrong_client' })
    await expect(
      env.verifier.verify(await env.token({ token_use: 'access', client_id: CLIENT, sub: 's' })),
    ).rejects.toMatchObject({ reason: 'wrong_scope' })
    await expect(
      env.verifier.verify(
        await new SignJWT({
          token_use: 'access',
          client_id: CLIENT,
          scope: 'openid quiver/api.read',
        })
          .setProtectedHeader({ alg: 'RS256', kid: 'kid-1' })
          .setIssuer(ISSUER)
          .setExpirationTime('5m')
          .sign(env.privateKey),
      ),
    ).rejects.toMatchObject({ reason: 'bad_token' })
    await expect(
      env.verifier.verify(
        await env.token(
          { token_use: 'access', client_id: CLIENT, scope: 'openid quiver/api.read', sub: 's' },
          { issuer: 'https://example.invalid' },
        ),
      ),
    ).rejects.toMatchObject({ reason: 'bad_token' })
  })

  it('falls back through username claims and treats a blank origin as absent', async () => {
    const env = await verifier()
    const fromCognito = await env.verifier.verify(
      await env.token({
        token_use: 'access',
        client_id: CLIENT,
        scope: 'openid quiver/api.read',
        'cognito:username': 'from-claim',
        origin_jti: '',
        sub: 'sub-2',
      }),
    )
    expect(fromCognito.username).toBe('from-claim')
    expect(fromCognito.originJti).toBeNull()
    const fromSub = await env.verifier.verify(
      await env.token({
        token_use: 'access',
        client_id: CLIENT,
        scope: 'openid quiver/api.read',
        sub: 'sub-3',
      }),
    )
    expect(fromSub.username).toBe('sub-3')
    expect(exactAssistantScope('openid')).toBe(false)
    expect(exactAssistantScope('openid quiver/api.read extra')).toBe(false)
    expect(exactAssistantScope('openid quiver/api.read')).toBe(true)
    expect(exactAssistantScope('openid quiver/api.read quiver/api.write')).toBe(true)
    expect(exactAssistantScope('quiver/api.write')).toBe(false)
    expect(exactAssistantScope('openid quiver/api.write')).toBe(false)
  })

  it('shares one JWKS function per pool', () => {
    clearSharedCognitoJwksForTests()
    expect(buildCognitoIssuerIdToken('us-east-2', 'us-east-2_pool')).toBe(ISSUER)
    expect(buildCognitoJwksUrl('us-east-2', 'us-east-2_pool')).toBe(
      `${ISSUER}/.well-known/jwks.json`,
    )
    const first = sharedCognitoRemoteJwks('us-east-2', 'us-east-2_pool')
    const second = sharedCognitoRemoteJwks('us-east-2', 'us-east-2_pool')
    expect(second).toBe(first)
    const built = CognitoAccessTokenVerifier.forUserPool({
      region: 'us-east-2',
      userPoolId: 'us-east-2_pool',
      assistantClientId: CLIENT,
    })
    expect(built).toBeInstanceOf(CognitoAccessTokenVerifier)
    clearSharedCognitoJwksForTests()
    expect(sharedCognitoRemoteJwks('us-east-2', 'us-east-2_pool')).not.toBe(first)
  })
})
