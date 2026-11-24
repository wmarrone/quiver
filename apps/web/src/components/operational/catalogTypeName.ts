import {
  CONTRACT_TYPE_BY_KEY,
  LICENSE_TYPE_BY_KEY,
  type ContractTypeKey,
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
