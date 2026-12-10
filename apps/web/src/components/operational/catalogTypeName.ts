import {
  CONTRACT_TYPE_BY_KEY,
  CREDENTIAL_TYPE_BY_KEY,
  LICENSE_TYPE_BY_KEY,
  type ContractTypeKey,
  type CredentialTypeKey,
  type LicenseTypeKey,
} from '@quiver/types'

export function contractTypeName(
  contractType: ContractTypeKey | null,
  unknownLabel: string | null,
): string {
  if (contractType != null) return CONTRACT_TYPE_BY_KEY.get(contractType)?.name ?? contractType
  return unknownLabel ?? 'Unknown'
}

export function licenseTypeName(
  licenseType: LicenseTypeKey | null,
  unknownLabel: string | null,
): string {
  if (licenseType != null) return LICENSE_TYPE_BY_KEY.get(licenseType)?.name ?? licenseType
  return unknownLabel ?? 'Unknown'
}

/**
 * Display name for a credential type key/unknown label (QVR-201).
 * Pre-existing rows with `null` type intentionally render blank (`''`), never `'Other'`.
 */
export function credentialTypeName(
  credentialType: CredentialTypeKey | null | undefined,
  unknownLabel: string | null | undefined,
): string {
  if (credentialType != null) {
    return CREDENTIAL_TYPE_BY_KEY.get(credentialType)?.name ?? credentialType
  }
  return unknownLabel ?? ''
}
