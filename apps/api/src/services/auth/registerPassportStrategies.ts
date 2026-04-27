import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
} from '@aws-sdk/client-cognito-identity-provider'
import type { Request } from 'express'
import type { PassportStatic, Strategy } from 'passport'
import OpenIDConnectStrategy from 'passport-openidconnect'
import { Strategy as CustomStrategy } from 'passport-custom'
import type { DataSource } from 'typeorm'
import { User } from '../../entities/User'
import {
  getApiPublicBaseUrl,
  getAwsRegion,
  getCognitoOAuthBaseUrl,
  getCognitoUserPoolId,
} from '../../config/env'
import { buildCognitoIssuerIdToken, verifyCognitoIdToken } from '../cognito/tokenVerifier'
import type { CognitoIdTokenVerifier } from '../cognito/tokenVerifier'
import type { CognitoProvisioningService } from '../cognito/CognitoProvisioningService'
import type { AuditLogWriter } from '../audit/AuditLogWriter'
import { onAuthSuccess } from './onAuthSuccess'
import type { CognitoAppClientCredentials } from './loadCognitoAppClient'
import { cognitoSecretHash } from './cognitoSecretHash'
import { AuthDomain } from '../../entities/AuthDomain'
import { IsNull } from 'typeorm'

export type RegisterPassportOptions = {
  passport: PassportStatic
  dataSource: DataSource
  cognitoAppClient: CognitoAppClientCredentials
  idTokenVerifier: CognitoIdTokenVerifier
  cognitoProv: CognitoProvisioningService
}

/**
 * Wires `passport-openidconnect` (Cognito as OIDC broker), `passport-custom` (native password),
 * and session user serialization. Managed-login `GET /auth/callback` still uses `tokenExchange` + Plan 03
 * `tokenVerifier` so email-first `identity_provider` works without storing Passport OAuth state in advance.
 */
export async function registerPassportStrategies(opts: RegisterPassportOptions): Promise<void> {
  const { passport, dataSource, cognitoAppClient, idTokenVerifier, cognitoProv } = opts
  const userRepo = dataSource.getRepository(User)

  passport.serializeUser((user, done) => {
    const u = user as User
    done(null, u.id)
  })
  passport.deserializeUser((id: number, done) => {
    void (async () => {
      try {
        const u = await userRepo.findOne({ where: { id } })
        done(null, u ?? undefined)
      } catch (e) {
        done(e)
      }
    })()
  })

  const region = getAwsRegion()
  const pool = getCognitoUserPoolId()
  const oidcIssuer = buildCognitoIssuerIdToken(region, pool)
  const base = getCognitoOAuthBaseUrl()
  const callback = `${getApiPublicBaseUrl()}/auth/callback`
  const oidc = new OpenIDConnectStrategy(
    {
      issuer: oidcIssuer,
      authorizationURL: `${base}/oauth2/authorize`,
      tokenURL: `${base}/oauth2/token`,
      userInfoURL: `${base}/oauth2/userInfo`,
      clientID: cognitoAppClient.clientId,
      clientSecret: cognitoAppClient.clientSecret ?? undefined,
      callbackURL: callback,
      scope: 'openid email profile',
    },
    (_issuer: string, _profile: unknown, done: (err: unknown, user?: false) => void) => {
      done(
        new Error(
          'Use /auth/callback with code exchange; cognito-oidc strategy is registered for Passport only',
        ),
        false,
      )
    },
  )
  oidc.name = 'cognito-oidc'
  passport.use('cognito-oidc', oidc as Strategy)

  const cip = new CognitoIdentityProviderClient({ region })
  passport.use(
    'cognito-native',
    new CustomStrategy((req, done) => {
      void (async () => {
        const username = typeof req.body?.username === 'string' ? req.body.username : ''
        const password = typeof req.body?.password === 'string' ? req.body.password : ''
        if (username.length === 0 || password.length === 0) {
          return done(null, false)
        }
        try {
          const p: Record<string, string> = {
            USERNAME: username,
            PASSWORD: password,
          }
          if (cognitoAppClient.clientSecret) {
            p.SECRET_HASH = cognitoSecretHash(
              username,
              cognitoAppClient.clientId,
              cognitoAppClient.clientSecret,
            )
          }
          const out = await cip.send(
            new InitiateAuthCommand({
              ClientId: cognitoAppClient.clientId,
              AuthFlow: 'USER_PASSWORD_AUTH',
              AuthParameters: p,
            }),
          )
          const auth = out.AuthenticationResult
          if (auth == null || !auth.IdToken) {
            return done(null, false)
          }
          const v = await verifyCognitoIdToken(idTokenVerifier, auth.IdToken)
          const { user } = await onAuthSuccess(v, {
            dataSource,
            ipAddress:
              (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ??
              req.ip ??
              '0.0.0.0',
            audit: (req as Request & { audit?: AuditLogWriter }).audit,
          })
          return done(null, user)
        } catch (e) {
          return done(e)
        }
      })()
    }),
  )

  try {
    const idps = await cognitoProv.listIdentityProviders()
    const oidcRows = await dataSource
      .getRepository(AuthDomain)
      .find({ where: { deactivatedAt: IsNull(), syncStatus: 'active' } })
    for (const ad of oidcRows) {
      if (ad.cognitoIdpName) {
        const has = idps.Providers?.some((p) => p.ProviderName === ad.cognitoIdpName)
        if (has === false) {
          void process.stderr.write(
            `auth: auth_domain ${ad.slug} lists cognitoIdpName=${ad.cognitoIdpName} but Cognito has no such IdP\n`,
          )
        }
      }
    }
  } catch {
    // Local dev / tests without AWS — IdP list is best-effort at boot
  }
}
