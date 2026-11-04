import type { PassportStatic } from 'passport'
import type { DataSource } from 'typeorm'
import { User } from '../../entities/User'
import type { AuthDomainSyncService } from '../authDomainSync/AuthDomainSyncService'

export type RegisterPassportOptions = {
  passport: PassportStatic
  dataSource: DataSource
  /** When set, logs remaining auth-domain drift after boot repair (missing IdPs, etc.). */
  authDomainSync?: AuthDomainSyncService | null
}

/**
 * Session user serialization / deserialization. Browser OAuth uses hand-rolled routes
 * in `routes/auth.ts` — there are no OIDC or password Passport strategies. See
 * docs/identity-and-auth-architecture.md §5.7.
 */
export async function registerPassportStrategies(opts: RegisterPassportOptions): Promise<void> {
  const { passport, dataSource, authDomainSync } = opts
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

  if (authDomainSync == null) {
    return
  }

  try {
    const drift = await authDomainSync.listDrift()
    for (const d of drift) {
      if (d.issue === 'cognito_idp_missing') {
        void process.stderr.write(
          `auth: auth_domain ${d.slug} lists cognitoIdpName=${d.cognitoIdpName ?? 'null'} but Cognito has no such IdP\n`,
        )
      } else if (d.issue === 'cognito_idp_unattached') {
        void process.stderr.write(
          `auth: auth_domain ${d.slug} IdP ${d.cognitoIdpName} exists in the pool but is not enabled on the app client (SupportedIdentityProviders)\n`,
        )
      } else if (d.issue === 'cognito_idp_unattached_assistant') {
        void process.stderr.write(
          `auth: auth_domain ${d.slug} IdP ${d.cognitoIdpName} exists in the pool but is not enabled on the assistant app client (SupportedIdentityProviders)\n`,
        )
      }
    }
  } catch {
    // Local dev / tests without AWS — drift list is best-effort at boot
  }
}
