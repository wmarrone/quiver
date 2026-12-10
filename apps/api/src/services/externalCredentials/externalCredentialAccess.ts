import type { Response } from 'express'
import { In, IsNull, Not, type DataSource, type FindOptionsWhere } from 'typeorm'
import {
  EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY,
  type ExternalCredentialHostTypeKey,
} from '@quiver/types'
import type { ExternalCredentialRevealDirection } from '../../audit/externalCredentialAuditActions'
import { ExternalCredential } from '../../entities/ExternalCredential'
import {
  PROBLEM_TYPES,
  problemResult,
  sendProblemResult,
  type ProblemResult,
} from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { operationalWriteAllowed } from '../authz/investorOriginWrite'
import { PASSWORD_PREVIEW_FULL_MASK } from '../crypto/passwordPreview'
import { resolveMasterDataScopeOrgIds } from '../masterData/resolveMasterDataScope'
import {
  checkCrossOrgWriteAccess,
  checkEffectiveOrgWriteAccess,
} from '../operational/opsScopeWriteTarget'
import { resolveReadableOpsScopeOrgIds } from '../operational/readableOpsScope'

export type VendorWriteAction = 'create' | 'update' | 'rotate' | 'deactivate'

export type VendorRevealDecision =
  | { allowed: true; direction: ExternalCredentialRevealDirection }
  | { allowed: false; problem: ProblemResult }

export type CredentialRowAccess = {
  canReveal: boolean
  canWrite: boolean
  maskPreview: boolean
}

export type CredentialRowLike = Pick<ExternalCredential, 'hostType' | 'orgId' | 'deactivatedAt'>

export type CredentialRowAccessEvaluator = {
  evaluateRow: (row: CredentialRowLike) => Promise<CredentialRowAccess>
}

export type VisibleExternalCredentialScope = {
  opsOrgIds: ReadonlySet<number>
  visibleOrgIds: number[]
}

const REVEAL_FORBIDDEN_DETAIL =
  'Only the owning organization or an organization above it can reveal this credential.'

const EMPTY_SCOPE: ReadonlySet<number> = new Set<number>()
const VENDOR_HOST_TYPE_CODE = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get('vendor')!.code

/**
 * Gate 1 (owner write gate): vendor create, update, rotate, and deactivate stay
 * strictly owning-org only (`effectiveOrgId === owningOrgId`).
 * Kept completely separate from the reveal gate.
 */
export function isVendorCredentialOwner(principal: Principal, owningOrgId: number): boolean {
  return principal.effectiveOrgId === owningOrgId
}

export function checkVendorOwnerWriteGate(
  principal: Principal,
  hostType: ExternalCredentialHostTypeKey,
  owningOrgId: number,
  action: VendorWriteAction,
): ProblemResult | null {
  if (hostType !== 'vendor' || isVendorCredentialOwner(principal, owningOrgId)) {
    return null
  }
  return problemResult(
    403,
    PROBLEM_TYPES.forbidden,
    'Access denied',
    `Only the owning organization can ${action} credentials on a shared vendor.`,
  )
}

export function assertVendorOwnerWriteGate(
  principal: Principal,
  hostType: ExternalCredentialHostTypeKey,
  owningOrgId: number,
  action: VendorWriteAction,
  res: Response,
): boolean {
  const denied = checkVendorOwnerWriteGate(principal, hostType, owningOrgId, action)
  if (denied == null) return true
  sendProblemResult(res, denied)
  return false
}

/**
 * Gate 2 (reveal gate): reveal scope is the readable operations scope exactly as
 * `resolveReadableOpsScopeOrgIds` returns it (drops only stakeholder-only paths;
 * no access-level filter and no `featureKeys` narrowing).
 */
export async function resolveVendorRevealScopeOrgIds(
  dataSource: DataSource,
  principal: Principal,
): Promise<ReadonlySet<number>> {
  const ids = await resolveReadableOpsScopeOrgIds(dataSource, principal)
  return new Set(ids)
}

/**
 * Visible org scope for credential lookup and org-wide listing: readable ops scope
 * unioned with master-data scope. Returns the ops half separately so callers can
 * reuse it as the vendor reveal scope without a second query.
 */
export async function resolveVisibleOrgScope(
  dataSource: DataSource,
  principal: Principal,
): Promise<VisibleExternalCredentialScope> {
  const [opsOrgIds, master] = await Promise.all([
    resolveVendorRevealScopeOrgIds(dataSource, principal),
    resolveMasterDataScopeOrgIds(dataSource, principal.effectiveOrgId),
  ])
  return {
    opsOrgIds,
    visibleOrgIds: [...new Set([...opsOrgIds, ...master])],
  }
}

/**
 * TypeORM `WHERE` clauses enforcing that `vendor` credentials read across
 * `ops ∪ master-data` (`visibleOrgIds`) while non-vendor credentials read
 * strictly from the caller's readable operations scope (`opsOrgIds`).
 */
export function visibleCredentialWhere(
  scope: VisibleExternalCredentialScope,
  base: FindOptionsWhere<ExternalCredential> = {},
  hostTypeCode: number | null = null,
): FindOptionsWhere<ExternalCredential>[] {
  if (hostTypeCode != null) {
    const orgIds =
      hostTypeCode === VENDOR_HOST_TYPE_CODE ? scope.visibleOrgIds : [...scope.opsOrgIds]
    return orgIds.length === 0 ? [] : [{ ...base, hostType: hostTypeCode, orgId: In(orgIds) }]
  }
  const clauses: FindOptionsWhere<ExternalCredential>[] = []
  if (scope.visibleOrgIds.length > 0) {
    clauses.push({ ...base, hostType: VENDOR_HOST_TYPE_CODE, orgId: In(scope.visibleOrgIds) })
  }
  if (scope.opsOrgIds.size > 0) {
    clauses.push({ ...base, hostType: Not(VENDOR_HOST_TYPE_CODE), orgId: In([...scope.opsOrgIds]) })
  }
  return clauses
}

/**
 * Lists every external credential visible in `scope` (`ops ∪ master-data` for
 * `vendor` rows, readable ops scope only for non-vendor rows).
 */
export async function findVisibleCredentials(
  dataSource: DataSource,
  scope: VisibleExternalCredentialScope,
  opts: { hostTypeCode?: number | null; includeDeactivated?: boolean },
): Promise<ExternalCredential[]> {
  const where = visibleCredentialWhere(
    scope,
    opts.includeDeactivated ? {} : { deactivatedAt: IsNull() },
    opts.hostTypeCode ?? null,
  )
  if (where.length === 0) return []
  return dataSource.getRepository(ExternalCredential).find({
    where,
    order: { label: 'ASC', id: 'ASC' },
  })
}

/**
 * Gate 2 decision: vendor reveal goes down (effective org, descendant practices,
 * and support-service coverage networks in `revealScopeOrgIds`), never up.
 * Never borrows Gate 1.
 */
export function evaluateVendorRevealGate(
  principal: Principal,
  owningOrgId: number,
  revealScopeOrgIds: ReadonlySet<number>,
): VendorRevealDecision {
  if (owningOrgId === principal.effectiveOrgId) {
    return { allowed: true, direction: 'self' }
  }
  if (revealScopeOrgIds.has(owningOrgId)) {
    return { allowed: true, direction: 'down' }
  }
  return {
    allowed: false,
    problem: problemResult(403, PROBLEM_TYPES.forbidden, 'Access denied', REVEAL_FORBIDDEN_DETAIL),
  }
}

export function maskCredentialPreview(storedPreview: string, maskPreview: boolean): string {
  return maskPreview ? PASSWORD_PREVIEW_FULL_MASK : storedPreview
}

async function evaluateVendorRowAccess(
  principal: Principal,
  owningOrgId: number,
  deactivated: boolean,
  getRevealScope: () => Promise<ReadonlySet<number>>,
  getEffectiveWriteAllowed: () => Promise<boolean>,
): Promise<CredentialRowAccess> {
  const scope = owningOrgId === principal.effectiveOrgId ? EMPTY_SCOPE : await getRevealScope()
  const decision = evaluateVendorRevealGate(principal, owningOrgId, scope)
  const maskPreview = !decision.allowed
  if (deactivated) {
    return { canReveal: false, canWrite: false, maskPreview }
  }
  const effectiveWriteAllowed = await getEffectiveWriteAllowed()
  return {
    canReveal: decision.allowed && effectiveWriteAllowed,
    canWrite: isVendorCredentialOwner(principal, owningOrgId) && effectiveWriteAllowed,
    maskPreview,
  }
}

async function evaluateNonVendorRowAccess(
  principal: Principal,
  owningOrgId: number,
  deactivated: boolean,
  getEffectiveWriteAllowed: () => Promise<boolean>,
  getCrossOrgWriteAllowed: (orgId: number) => Promise<boolean>,
): Promise<CredentialRowAccess> {
  if (deactivated) {
    return { canReveal: false, canWrite: false, maskPreview: false }
  }
  const effectiveWriteAllowed = await getEffectiveWriteAllowed()
  const allowed =
    effectiveWriteAllowed &&
    (owningOrgId === principal.effectiveOrgId || (await getCrossOrgWriteAllowed(owningOrgId)))
  return { canReveal: allowed, canWrite: allowed, maskPreview: false }
}

/**
 * Per-request evaluator computing `canReveal`, `canWrite`, and `maskPreview`
 * from the same policy checks the write and reveal handlers enforce, memoized
 * per request/org to avoid per-row queries.
 *
 * - `canReveal`: what the server allows this caller to reveal on this row.
 * - `canWrite`: what the server allows this caller to edit, rotate, or deactivate on this row.
 * - `maskPreview`: true only on vendor rows the vendor reveal gate refuses (upward).
 */
export function createCredentialRowAccessEvaluator(
  dataSource: DataSource,
  principal: Principal,
  precomputedRevealScope?: ReadonlySet<number>,
): CredentialRowAccessEvaluator {
  let revealScopePromise: Promise<ReadonlySet<number>> | null =
    precomputedRevealScope != null ? Promise.resolve(precomputedRevealScope) : null
  let effectiveWritePromise: Promise<boolean> | null = null
  const crossOrgWriteCache = new Map<number, Promise<boolean>>()

  const getRevealScope = (): Promise<ReadonlySet<number>> => {
    if (revealScopePromise == null) {
      revealScopePromise = resolveVendorRevealScopeOrgIds(dataSource, principal)
    }
    return revealScopePromise
  }

  const getEffectiveWriteAllowed = (): Promise<boolean> => {
    if (effectiveWritePromise == null) {
      effectiveWritePromise = !operationalWriteAllowed(principal)
        ? Promise.resolve(false)
        : checkEffectiveOrgWriteAccess(dataSource, principal).then((problem) => problem == null)
    }
    return effectiveWritePromise
  }

  const getCrossOrgWriteAllowed = (owningOrgId: number): Promise<boolean> => {
    const cached = crossOrgWriteCache.get(owningOrgId)
    if (cached != null) return cached
    const pending = checkCrossOrgWriteAccess(dataSource, principal, owningOrgId).then(
      (problem) => problem == null,
    )
    crossOrgWriteCache.set(owningOrgId, pending)
    return pending
  }

  return {
    evaluateRow: (row) => {
      const deactivated = row.deactivatedAt != null
      return row.hostType === VENDOR_HOST_TYPE_CODE
        ? evaluateVendorRowAccess(
            principal,
            row.orgId,
            deactivated,
            getRevealScope,
            getEffectiveWriteAllowed,
          )
        : evaluateNonVendorRowAccess(
            principal,
            row.orgId,
            deactivated,
            getEffectiveWriteAllowed,
            getCrossOrgWriteAllowed,
          )
    },
  }
}

export async function evaluateCredentialRow(
  dataSource: DataSource,
  principal: Principal,
  row: CredentialRowLike,
): Promise<CredentialRowAccess> {
  return createCredentialRowAccessEvaluator(dataSource, principal).evaluateRow(row)
}
