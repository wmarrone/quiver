import type { OpsScopeKey } from './opsScopes.js'

export type ContractCoverageCheckInput<T extends number | string> = {
  contractScope: OpsScopeKey
  /** Set when `contractScope === 'location'`; null otherwise. */
  contractLocationKey: T | null
  /** Set when `contractScope === 'practice'`; empty means all locations of the practice. */
  appliesToLocationKeys: readonly T[]
  /** Only practice (`org`) and `location` credentials can link to a vendor contract. */
  hostType: 'org' | 'location'
  /** Location key (id or slug) when `hostType === 'location'`; null when `hostType === 'org'`. */
  hostLocationKey: T | null
}

/**
 * Pure coverage rule for linking a practice/location external credential to a vendor contract
 * (QVR-201 R7a(e) / BH201R2-1). Shared by API write validation, API read-time needs-relink
 * checks, and Web picker filtering so all three enforce identical coverage rules:
 * - A network contract is never a link target.
 * - A practice-hosted (`org`) credential is covered only by a practice contract.
 * - A location contract covers only its own location.
 * - A practice contract with an empty applies-to list covers every location of that practice.
 * - A practice contract with a non-empty applies-to list covers only the listed locations.
 */
export function contractCoversCredentialHost<T extends number | string>(
  input: ContractCoverageCheckInput<T>,
): boolean {
  if (input.contractScope === 'network') return false
  if (input.hostType === 'org') return input.contractScope === 'practice'
  if (input.hostLocationKey == null) return false
  if (input.contractScope === 'location') {
    return input.contractLocationKey === input.hostLocationKey
  }
  if (input.appliesToLocationKeys.length === 0) return true
  return input.appliesToLocationKeys.includes(input.hostLocationKey)
}
