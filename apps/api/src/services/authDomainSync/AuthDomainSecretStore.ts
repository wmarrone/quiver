import type { EncryptedFieldService, FieldRef } from '../crypto/EncryptedFieldService'

/**
 * The IdP OIDC client secret is org data (it belongs to the customer's identity
 * provider), so it lives in an encrypted column rather than Secrets Manager. No
 * human ever reads it back, which is why there is no reveal endpoint — not a
 * reason to keep it in Secrets Manager. See docs/adr/0005-application-field-encryption.md.
 */
export class AuthDomainClientSecretMissingError extends Error {
  readonly code = 'AUTH_DOMAIN_CLIENT_SECRET_MISSING'
  constructor(authDomainSlug: string) {
    super(
      `Auth domain ${authDomainSlug} has no stored OIDC client secret ciphertext; ` +
        `PATCH the auth domain with provider_config.client_secret to set it`,
    )
    this.name = 'AuthDomainClientSecretMissingError'
  }
}

function ref(authDomainSlug: string): FieldRef {
  return { purpose: 'auth_domain.oidc_client_secret', subject: authDomainSlug }
}

/** Returns the `v1:` ciphertext to persist in `auth_domain.oidc_client_secret_ciphertext`. */
export async function putAuthDomainClientSecret(
  encryptedFields: EncryptedFieldService,
  authDomainSlug: string,
  clientSecret: string,
): Promise<string> {
  return encryptedFields.encrypt(clientSecret, ref(authDomainSlug))
}

/**
 * Decrypts the stored client secret for a Cognito IdP create or update. Missing
 * ciphertext is an error, never an empty secret: Cognito would accept the empty
 * string and every federated sign-in through that IdP would then fail.
 */
export async function getAuthDomainClientSecret(
  encryptedFields: EncryptedFieldService,
  authDomainSlug: string,
  oidcClientSecretCiphertext: string | null,
): Promise<string> {
  if (oidcClientSecretCiphertext == null || oidcClientSecretCiphertext.length === 0) {
    throw new AuthDomainClientSecretMissingError(authDomainSlug)
  }
  return encryptedFields.decrypt(oidcClientSecretCiphertext, ref(authDomainSlug))
}
