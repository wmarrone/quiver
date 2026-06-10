const IMPERSONATION_ONLY_SUFFIX = '.example.com'

/**
 * True when `domain` is a subdomain of example.com (not the apex).
 * Used for impersonation-only auth domains in dev/test — skips DNS/Cognito and blocks login routing.
 */
export function isImpersonationOnlyAuthDomain(domain: string): boolean {
  const d = domain.trim().toLowerCase()
  return d.endsWith(IMPERSONATION_ONLY_SUFFIX) && d.length > IMPERSONATION_ONLY_SUFFIX.length
}
