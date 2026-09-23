import type request from 'supertest'
import { SignJWT, type KeyLike } from 'jose'
import type { Express } from 'express'
import { expect, type Mock } from 'vitest'
import { buildCognitoIssuerIdToken } from '../../../apps/api/src/services/cognito/tokenVerifier'

export async function loginWithMockJwtCallback(
  agent: ReturnType<typeof request.agent>,
  opts: {
    app: Express
    email: string
    idTokenSigningKey: KeyLike
    exchangeAuthorizationCode: Mock<
      (code: string, redirectUri: string, cred: unknown) => Promise<unknown>
    >
    cognitoSub?: string
    cognitoUsername?: string
  },
): Promise<void> {
  const init = await agent.post('/auth/initiate').send({ email: opts.email }).expect(200)
  const redirectUrl = init.body.redirectUrl as string | null
  if (typeof redirectUrl !== 'string' || redirectUrl.length === 0) {
    expect.fail(
      `POST /auth/initiate returned no redirectUrl (a rate-limit trip is 200 with redirectUrl null): ${JSON.stringify(init.body)}`,
    )
  }
  const stateMatch = redirectUrl.match(/state=([^&]+)/)
  if (stateMatch == null) {
    throw new Error(`missing state in redirectUrl: ${redirectUrl}`)
  }
  const state = decodeURIComponent(stateMatch[1]!)
  const region = process.env.AWS_REGION ?? 'us-east-2'
  const pool = process.env.COGNITO_USER_POOL_ID!
  const clientId = process.env.COGNITO_APP_CLIENT_ID!
  const issuer = buildCognitoIssuerIdToken(region, pool)
  const idToken = await new SignJWT({
    token_use: 'id',
    sub: opts.cognitoSub ?? `sub-${opts.email}`,
    email: opts.email,
    'cognito:username': opts.cognitoUsername ?? 'test-username',
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'int-k1' })
    .setIssuer(issuer)
    .setAudience(clientId)
    .setIssuedAt()
    .setExpirationTime('2h')
    .sign(opts.idTokenSigningKey)

  opts.exchangeAuthorizationCode.mockResolvedValueOnce({
    idToken,
    accessToken: 'at',
    refreshToken: 'rt',
  })
  await agent.get('/auth/callback').query({ code: 'c1', state }).expect(302)
}
