import { In, type DataSource } from 'typeorm'
import type {
  CredentialTypeKey,
  ExternalCredentialHostTypeKey,
  ExternalCredentialLinkedContract,
} from '@quiver/types'
import {
  CREDENTIAL_TYPE_BY_CODE,
  CREDENTIAL_TYPE_BY_KEY,
  EXTERNAL_CREDENTIAL_HOST_TYPE_BY_CODE,
  catalogAuditValue,
  contractCoversCredentialHost,
  readCatalogCode,
} from '@quiver/types'
import type { ExternalCredential } from '../../entities/ExternalCredential'
import { VendorContract } from '../../entities/VendorContract'
import { PROBLEM_TYPES, problemResult, type ProblemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { loadAppliesToLocationIds } from '../authz/nonclinicalHostScope'
import {
  nonclinicalAccessProblem,
  rowVisibleByLocationAndCoverage,
} from '../authz/resolveNonclinicalScope'
import {
  isGrantedInAccess,
  resolveEffectiveFeatures,
} from '../featureAccess/resolveEffectiveFeatures'
import { getVendorContract, scopeKey } from '../iwmsReads/vendorContracts'
import { resolveReadableOpsScopeOrgIds } from '../operational/readableOpsScope'

/** Fixed 403 title for R7a checks (c), (e), and (f) — never reveals org, location, or status. */
export const CONTRACT_LINK_FORBIDDEN_TITLE = 'Contract cannot be linked to this credential'

export const CONTRACT_LINK_HOST_TYPE_DETAIL =
  'Only practice or location credentials can be linked to a vendor contract.'

export type ValidateContractLinkInput = {
  credentialOrgId: number
  hostType: ExternalCredentialHostTypeKey
  hostLocationSlug: string | null
  linkedContractSlug: string
}

export type ValidateContractLinkResult =
  | { kind: 'ok'; contractId: number; contractSlug: string }
  | ProblemResult

/**
 * Resolves and validates a linked vendor contract target for a practice/location credential
 * (QVR-201 R7a steps 2–3, BH201R2-3).
 *
 * Callers MUST run all credential-side checks (feature, host, scope, write admission) first.
 * - Unreadable, missing, out-of-scope, or lacking-feature contracts return the generic 404
 *   from `getVendorContract` (anti-oracle).
 * - Readable contracts that fail same-org (c), host coverage (e), or active status (f) all
 *   return one fixed-title 403 with no detail.
 */
export async function validateContractLinkTarget(
  dataSource: DataSource,
  principal: Principal,
  input: ValidateContractLinkInput,
): Promise<ValidateContractLinkResult> {
  if (input.hostType !== 'org' && input.hostType !== 'location') {
    return problemResult(
      400,
      PROBLEM_TYPES.validationFailed,
      'Validation failed',
      CONTRACT_LINK_HOST_TYPE_DETAIL,
    )
  }

  const access = await resolveEffectiveFeatures(dataSource, principal)
  if (!isGrantedInAccess(access, 'operational.facilities.manage')) {
    return problemResult(404, PROBLEM_TYPES.notFound, 'Vendor contract not found')
  }

  const contractRes = await getVendorContract(dataSource, principal, {
    slug: input.linkedContractSlug,
    includeDeactivated: true,
  })
  if (contractRes.kind === 'problem') {
    return contractRes
  }

  const contract = contractRes.body
  const sameOrg = contract.orgId === input.credentialOrgId
  const coversHost = contractCoversCredentialHost({
    contractScope: contract.scope,
    contractLocationKey: contract.locationSlug,
    appliesToLocationKeys: contract.appliesToLocationSlugs,
    hostType: input.hostType,
    hostLocationKey: input.hostLocationSlug,
  })
  const isActive = contract.deactivatedAt === null

  if (!sameOrg || !coversHost || !isActive) {
    return problemResult(403, PROBLEM_TYPES.forbidden, CONTRACT_LINK_FORBIDDEN_TITLE)
  }

  return { kind: 'ok', contractId: contract.id, contractSlug: contract.slug }
}

type ContractReadabilityContext = {
  canReadAnyContract: boolean
  readableOrgIds: ReadonlySet<number>
}

async function resolveContractReadabilityContext(
  dataSource: DataSource,
  principal: Principal,
): Promise<ContractReadabilityContext> {
  if (nonclinicalAccessProblem(principal.nonclinicalScope) != null) {
    return { canReadAnyContract: false, readableOrgIds: new Set() }
  }
  const access = await resolveEffectiveFeatures(dataSource, principal)
  if (!isGrantedInAccess(access, 'operational.facilities.manage')) {
    return { canReadAnyContract: false, readableOrgIds: new Set() }
  }
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal, {
    featureKeys: ['operational.facilities.manage'],
  })
  return { canReadAnyContract: true, readableOrgIds: new Set(scopeOrgIds) }
}

/**
 * Batched read-time linked-contract hydration (QVR-201 R7c / C2 / C3 / BH201P-4).
 *
 * Uses the exact same contract-read check as `GET /api/vendor-contracts/:slug` (including
 * `operational.facilities.manage` feature grant, readable ops scope, and unit coverage).
 * - If the caller cannot read the linked contract, returns `{ visible: false }` with no
 *   slug, active flag, or needs-relink flag (BH201P-4).
 * - If the caller can read the linked contract, returns `{ visible: true, slug, active, needsRelink }`.
 */
export async function hydrateLinkedContractStates(
  dataSource: DataSource,
  principal: Principal,
  rows: readonly Pick<
    ExternalCredential,
    'id' | 'orgId' | 'hostType' | 'hostId' | 'linkedVendorContractId'
  >[],
): Promise<Map<number, ExternalCredentialLinkedContract>> {
  const out = new Map<number, ExternalCredentialLinkedContract>()
  const contractIds = Array.from(
    new Set(rows.map((r) => r.linkedVendorContractId).filter((id): id is number => id != null)),
  )
  if (contractIds.length === 0) return out

  const [contracts, appliesMap, readability] = await Promise.all([
    dataSource.getRepository(VendorContract).find({
      where: { id: In(contractIds) },
      select: ['id', 'slug', 'orgId', 'scope', 'locationId', 'deactivatedAt'],
    }),
    loadAppliesToLocationIds(dataSource, 'contract', contractIds),
    resolveContractReadabilityContext(dataSource, principal),
  ])
  const contractById = new Map(contracts.map((c) => [c.id, c]))

  for (const row of rows) {
    if (row.linkedVendorContractId == null) continue
    const contract = contractById.get(row.linkedVendorContractId)
    if (contract == null) continue
    const appliesToIds = appliesMap.get(contract.id) ?? []
    const canRead =
      readability.canReadAnyContract &&
      readability.readableOrgIds.has(contract.orgId) &&
      rowVisibleByLocationAndCoverage(principal.nonclinicalScope, contract.locationId, appliesToIds)
    if (!canRead) {
      out.set(row.id, { visible: false })
      continue
    }
    const ht = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_CODE.get(row.hostType)?.key
    const covered =
      contract.orgId === row.orgId &&
      (ht === 'org' || ht === 'location') &&
      contractCoversCredentialHost({
        contractScope: scopeKey(contract.scope),
        contractLocationKey: contract.locationId,
        appliesToLocationKeys: appliesToIds,
        hostType: ht,
        hostLocationKey: ht === 'location' ? row.hostId : null,
      })
    out.set(row.id, {
      visible: true,
      slug: contract.slug,
      active: contract.deactivatedAt === null,
      needsRelink: !covered,
    })
  }
  return out
}

export function mapCredentialTypeFields(code: number | null): {
  credentialType: CredentialTypeKey | null
  credentialTypeUnknown: string | null
} {
  const read = readCatalogCode(code, CREDENTIAL_TYPE_BY_CODE)
  return {
    credentialType: read.key,
    credentialTypeUnknown: read.unknownLabel,
  }
}

export function resolveCredentialTypeCode(key: CredentialTypeKey): number {
  const def = CREDENTIAL_TYPE_BY_KEY.get(key)
  if (def == null) {
    throw new Error(`Unknown credential type key: ${key}`)
  }
  return def.code
}

export function credentialTypeAuditValue(code: number | null): string | null {
  return catalogAuditValue(code, CREDENTIAL_TYPE_BY_CODE)
}

export async function loadContractSlugById(
  dataSource: DataSource,
  contractId: number | null,
): Promise<string | null> {
  if (contractId == null) return null
  const row = await dataSource.getRepository(VendorContract).findOne({
    where: { id: contractId },
    select: ['id', 'slug'],
  })
  return row?.slug ?? null
}
