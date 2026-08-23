import type { EncryptedFieldService, FieldRef } from '../crypto/EncryptedFieldService'

/**
 * Only the password is encrypted. The username is non-secret and already lives
 * on the row, so keeping a second copy inside the ciphertext (as the Secrets
 * Manager JSON payload did) only creates two sources of truth that can disagree.
 */
export class ExternalCredentialSecretMissingError extends Error {
  readonly code = 'EXTERNAL_CREDENTIAL_SECRET_MISSING'
  constructor(credentialSlug: string) {
    super(`External credential ${credentialSlug} has no stored password ciphertext`)
    this.name = 'ExternalCredentialSecretMissingError'
  }
}

function ref(credentialSlug: string): FieldRef {
  return { purpose: 'external_credential.password', subject: credentialSlug }
}

/** Returns the `v1:` ciphertext to persist in `external_credential.password_ciphertext`. */
export async function putExternalCredentialPassword(
  encryptedFields: EncryptedFieldService,
  credentialSlug: string,
  password: string,
): Promise<string> {
  return encryptedFields.encrypt(password, ref(credentialSlug))
}

/**
 * Decrypts a stored password. Throws rather than returning an empty string:
 * a blank password field is indistinguishable from a working one in the UI, and
 * a decrypt failure means the ciphertext, the key policy, or the encryption
 * context is wrong (ADR-0005 rule 3).
 */
export async function getExternalCredentialPassword(
  encryptedFields: EncryptedFieldService,
  credentialSlug: string,
  row: { passwordCiphertext: string | null },
): Promise<string> {
  if (row.passwordCiphertext == null || row.passwordCiphertext.length === 0) {
    throw new ExternalCredentialSecretMissingError(credentialSlug)
  }
  return encryptedFields.decrypt(row.passwordCiphertext, ref(credentialSlug))
}
