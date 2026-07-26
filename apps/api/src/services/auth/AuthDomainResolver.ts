import { isImpersonationOnlyAuthDomain } from '@quiver/types'
import { IsNull, type DataSource } from 'typeorm'
import { AuthDomain } from '../../entities/AuthDomain'
import {
  getApiPublicBaseUrl,
  getCognitoAppClientId,
  getCognitoOAuthBaseUrl,
} from '../../config/env'

export type AuthDomainRouteResult = {
  authDomain: AuthDomain
  /** Full Cognito managed login authorize URL. */
  redirectUrl: string
  /** Present when this domain supports branching sign-in in the SPA. */
  signInOptions?: { emailOtp: boolean; cognitoHosted: boolean }
}

function extractEmailDomain(email: string): string | null {
  const t = email.trim().toLowerCase()
  const at = t.indexOf('@')
  if (at < 1 || at === t.length - 1) {
    return null
  }
  return t.slice(at + 1)
}

/**
 * Email-first domain routing: find active `auth_domain` row and build Cognito authorize URL.
 */
export class AuthDomainResolver {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Returns a managed-login redirect URL, or `null` if the domain is unknown.
   */
  async resolveByEmail(
    email: string,
    options: { state: string },
  ): Promise<AuthDomainRouteResult | null> {
    const domain = extractEmailDomain(email)
    if (domain == null) {
      return null
    }
    const repo = this.dataSource.getRepository(AuthDomain)
    const ad = await repo.findOne({
      where: { domain, deactivatedAt: IsNull(), syncStatus: 'active' },
    })
    if (ad == null || isImpersonationOnlyAuthDomain(ad.domain)) {
      return null
    }
    const base = getCognitoOAuthBaseUrl()
    const clientId = getCognitoAppClientId()
    const redirectUri = `${getApiPublicBaseUrl()}/auth/callback`
    const redirectUrl = buildCognitoManagedLoginUrl({
      base,
      clientId,
      redirectUri,
      state: options.state,
      authDomain: ad,
      loginHint: email.trim(),
    })
    const signInOptions =
      ad.providerType === 'cognito_native'
        ? { emailOtp: ad.emailOtpLoginEnabled, cognitoHosted: true as const }
        : undefined
    return { authDomain: ad, redirectUrl, ...(signInOptions != null ? { signInOptions } : {}) }
  }
}

function buildCognitoManagedLoginUrl(p: {
  base: string
  clientId: string
  redirectUri: string
  state: string
  authDomain: AuthDomain
  /** OIDC `login_hint` — Cognito uses this to prefill the sign-in identifier on the hosted UI. */
  loginHint: string
}): string {
  const u = new URL(`${p.base}/oauth2/authorize`)
  u.searchParams.set('client_id', p.clientId)
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('scope', 'openid email profile')
  u.searchParams.set('redirect_uri', p.redirectUri)
  u.searchParams.set('state', p.state)
  // Force re-auth so a prior Cognito SSO session (e.g. org user) is never silently reused.
  u.searchParams.set('prompt', 'login')
  const hint = p.loginHint.trim()
  if (hint.length > 0) {
    u.searchParams.set('login_hint', hint)
  }
  if (p.authDomain.providerType !== 'cognito_native' && p.authDomain.cognitoIdpName) {
    u.searchParams.set('identity_provider', p.authDomain.cognitoIdpName)
  }
  return u.toString()
}

/**
 * @internal test helper — domain matching without building URL
 */
export async function findActiveAuthDomainByEmailDomain(
  dataSource: DataSource,
  email: string,
): Promise<AuthDomain | null> {
  const d = ((): string | null => {
    const t = email.trim().toLowerCase()
    const at = t.indexOf('@')
    if (at < 1 || at === t.length - 1) return null
    return t.slice(at + 1)
  })()
  if (d == null) return null
  const ad = await dataSource.getRepository(AuthDomain).findOne({
    where: { domain: d, deactivatedAt: IsNull(), syncStatus: 'active' },
  })
  if (ad == null || isImpersonationOnlyAuthDomain(ad.domain)) {
    return null
  }
  return ad
}
