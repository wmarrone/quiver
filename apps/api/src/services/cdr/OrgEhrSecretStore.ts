import type { EncryptedFieldService, FieldRef } from '../crypto/EncryptedFieldService'

/**
 * Write-only store for the per-org EHR API bearer token. There is no reveal
 * endpoint: the token is read only by harvest and the connection test, and
 * `bearer_token_preview` is what operators see.
 *
 * The encryption-context subject is the **org** slug, not the connection slug:
 * `org_ehr_connection.org_id` is unique, so the two identify the same record,
 * and the org slug is known before the row exists.
 */
function ref(orgSlug: string): FieldRef {
  return { purpose: 'org_ehr_connection.bearer_token', subject: orgSlug }
}

/** Returns the `v1:` ciphertext to persist in `org_ehr_connection.bearer_token_ciphertext`. */
export async function putOrgEhrBearerTokenCiphertext(
  encryptedFields: EncryptedFieldService,
  orgSlug: string,
  bearerToken: string,
): Promise<string> {
  return encryptedFields.encrypt(bearerToken, ref(orgSlug))
}

/**
 * Decrypts the stored token. Throws on failure — a harvest run that proceeds
 * with an empty token would report an authentication error against the EHR and
 * hide a key-policy or encryption-context problem (ADR-0005 rule 3).
 */
export async function getOrgEhrBearerTokenPlaintext(
  encryptedFields: EncryptedFieldService,
  orgSlug: string,
  bearerTokenCiphertext: string,
): Promise<string> {
  return encryptedFields.decrypt(bearerTokenCiphertext, ref(orgSlug))
}
