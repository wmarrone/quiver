/** The only MySQL account the consent DELETE triggers allow. Created only by the CI test. */
import { CONSENT_PURGE_DB_USER } from '@quiver/types/consent-append-only'

export { CONSENT_PURGE_DB_USER }

/**
 * `SESSION_USER()` reports the name the client supplied. An anonymous account
 * (empty user name) or the purge account must not exist when migrations run.
 */
export function consentPurgeTestAllowed(host: string | undefined): boolean {
  return host === '127.0.0.1' || host === 'localhost'
}

export function consentDeployAccountBlockReason(userNames: readonly string[]): string | null {
  const blocked = userNames.some((name) => name === '' || name === CONSENT_PURGE_DB_USER)
  if (!blocked) return null
  return 'Refusing to migrate: quiver_consent_purge or an anonymous MySQL account exists. Creating that user in a deployed environment is a security event.'
}
