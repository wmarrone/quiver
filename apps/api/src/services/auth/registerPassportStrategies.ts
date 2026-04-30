import type { PassportStatic } from 'passport'
import type { DataSource } from 'typeorm'
import { User } from '../../entities/User'
import { IsNull } from 'typeorm'
import { AuthDomain } from '../../entities/AuthDomain'
import type { CognitoProvisioningService } from '../cognito/CognitoProvisioningService'

export type RegisterPassportOptions = {
  passport: PassportStatic
  dataSource: DataSource
  cognitoProv: CognitoProvisioningService
}

/**
 * Session user serialization / deserialization. Browser OAuth uses hand-rolled routes
 * in `routes/auth.ts` — there are no OIDC or password Passport strategies. See
 * docs/identity-and-auth-architecture.md §5.7.
 */
export async function registerPassportStrategies(opts: RegisterPassportOptions): Promise<void> {
  const { passport, dataSource, cognitoProv } = opts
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

  try {
    const idps = await cognitoProv.listIdentityProviders()
    const supportedOnClient = await cognitoProv.listAppClientSupportedIdentityProviders()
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
        } else if (!supportedOnClient.includes(ad.cognitoIdpName)) {
          void process.stderr.write(
            `auth: auth_domain ${ad.slug} IdP ${ad.cognitoIdpName} exists in the pool but is not enabled on the app client (SupportedIdentityProviders)\n`,
          )
        }
      }
    }
  } catch {
    // Local dev / tests without AWS — IdP list is best-effort at boot
  }
}
