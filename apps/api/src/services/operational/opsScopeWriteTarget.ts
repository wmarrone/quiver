import type { DataSource } from 'typeorm'
import type { Response } from 'express'
import { In, IsNull } from 'typeorm'
import { isPracticeOrgTypeCode, ORG_TYPE_BY_KEY, type FeatureKey } from '@quiver/types'
import { Location } from '../../entities/Location'
import { Org } from '../../entities/Org'
import {
  PROBLEM_TYPES,
  problemResult,
  sendProblem,
  sendProblemResult,
  type ProblemResult,
} from '../../middleware/problemJson'
import { assertStakeholderSubtreeReadOnly } from '../authz/investorOriginWrite'
import {
  operationalAdmissionDeniesWrite,
  resolveMergedOrgAdmission,
  type MergedOrgAdmission,
} from '../authz/mergedOrgAdmission'
import { isOperator } from '../authz/operatorAccess'
import type { Principal } from '../../types/principal'
import { FeatureAccessResolver } from '../featureAccess/FeatureAccessResolver'
import { resolveAssignedPracticesForAny } from '../featureAccess/resolveAssignedPractices'
import {
  sliceFinancialTree,
  VcpOrgRollupService,
  type AuthorizedFinancialTree,
} from '../vcp/vcpOrgRollupService'
import { resolveOpsScope, type OpsScopeOrg, type OpsScopeResolution } from './resolveOpsScope'

const SUPPORT_SERVICE_ORG_TYPE = ORG_TYPE_BY_KEY.get('support_service')!.code
const NETWORK_ORG_TYPE = ORG_TYPE_BY_KEY.get('network')!.code

export type OpsWriteTarget = {
  ownerOrgId: number
  ownerOrgSlug: string
  ownerName: string
  ownerEhrSystem: number | null
  ownerEhrPracticeId: string | null
  ownerType: number
  /** True when the owner is a practice (location/practice scope must target a practice). */
  isPractice: boolean
  scope: OpsScopeResolution
}

/**
 * Resolves the owning org for an IWMS create/patch.
 *
 * - `ownerPracticeSlug` set → that practice must be in the reachable portfolio / SS
 *   coverage (or self).
 * - `networkWide` true → owner is the effective Network, or the single Support Service
 *   coverage Network. The Support Service org never owns the row.
 * - otherwise → owner is the effective org (practice home, or network for network-scope).
 *
 * When the target differs from the effective org: Support Service callers need any
 * cross-org grant (IWMS is non-PHI); portfolio / holding callers need `full`.
 */
export async function resolveOpsWriteTarget(
  dataSource: DataSource,
  principal: Principal,
  opts: {
    ownerPracticeSlug?: string | null
    /** When true, force network-owned row (scope=network). */
    networkWide?: boolean
    /** Feature keys whose per-person regular-Network assignment narrows this write. */
    featureKeys?: readonly FeatureKey[]
    res: Response
  },
): Promise<OpsWriteTarget | null> {
  if (!assertStakeholderSubtreeReadOnly(principal, opts.res)) return null
  if (!(await assertEffectiveOrgWriteAccess(dataSource, principal, opts.res))) {
    return null
  }
  const baseScope = await resolveOpsScope(dataSource, principal.effectiveOrgId)
  if (baseScope == null) {
    sendProblem(opts.res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
    return null
  }

  let scope = baseScope
  let assignedPracticeSet: Set<number> | null = null
  if (opts.featureKeys != null && opts.featureKeys.length > 0) {
    const resolver = new FeatureAccessResolver(dataSource, principal)
    const assigned = await resolveAssignedPracticesForAny(
      dataSource,
      principal,
      opts.featureKeys,
      (key) => resolver.isRoleEligible(key),
    )
    if (assigned.kind === 'none') {
      if (opts.ownerPracticeSlug != null && opts.ownerPracticeSlug !== '') {
        sendProblem(
          opts.res,
          404,
          PROBLEM_TYPES.notFound,
          `Practice not found: ${opts.ownerPracticeSlug}`,
        )
        return null
      }
      sendProblem(
        opts.res,
        403,
        PROBLEM_TYPES.forbidden,
        'Access denied',
        'You do not have an active feature assignment covering this target.',
      )
      return null
    }
    if (assigned.kind === 'practices') {
      assignedPracticeSet = new Set(assigned.practiceOrgIds)
      const narrowedPractices = baseScope.practices.filter((p) => assignedPracticeSet!.has(p.id))
      scope = {
        ...baseScope,
        practices: narrowedPractices,
        scopeOrgIds: isPracticeOrgTypeCode(baseScope.self.type)
          ? assignedPracticeSet.has(baseScope.self.id)
            ? [baseScope.self.id]
            : []
          : narrowedPractices.map((p) => p.id),
        canOwnNetworkScope: false,
        operationalScopeOrgCount: isPracticeOrgTypeCode(baseScope.self.type)
          ? assignedPracticeSet.has(baseScope.self.id)
            ? 1
            : 0
          : narrowedPractices.length,
      }
    }
  }

  let owner: OpsScopeOrg

  if (opts.networkWide === true) {
    if (assignedPracticeSet != null) {
      sendProblem(
        opts.res,
        403,
        PROBLEM_TYPES.forbidden,
        'Access denied',
        'An all-practices feature assignment is required to author network-wide records.',
      )
      return null
    }
    const networkOwner = resolveNetworkWideOwner(scope)
    if (networkOwner == null) {
      sendProblem(
        opts.res,
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid request',
        'Network scope is only allowed when operating as a Network organization',
      )
      return null
    }
    owner = networkOwner
  } else if (opts.ownerPracticeSlug != null && opts.ownerPracticeSlug !== '') {
    const slug = opts.ownerPracticeSlug
    if (scope.self.slug === slug) {
      if (!isPracticeOrgTypeCode(scope.self.type)) {
        sendProblem(
          opts.res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'ownerPracticeSlug must refer to a practice organization',
        )
        return null
      }
      if (assignedPracticeSet != null && !assignedPracticeSet.has(scope.self.id)) {
        sendProblem(opts.res, 404, PROBLEM_TYPES.notFound, `Practice not found: ${slug}`)
        return null
      }
      owner = scope.self
    } else {
      const practice = scope.practices.find((p) => p.slug === slug)
      if (practice == null) {
        sendProblem(opts.res, 404, PROBLEM_TYPES.notFound, `Practice not found: ${slug}`)
        return null
      }
      owner = practice
    }
  } else {
    if (assignedPracticeSet != null) {
      if (isPracticeOrgTypeCode(scope.self.type)) {
        if (!assignedPracticeSet.has(scope.self.id)) {
          sendProblem(opts.res, 404, PROBLEM_TYPES.notFound, 'Practice not found')
          return null
        }
      } else {
        sendProblem(
          opts.res,
          403,
          PROBLEM_TYPES.forbidden,
          'Access denied',
          'An all-practices feature assignment is required to author network-wide records.',
        )
        return null
      }
    }
    owner = scope.self
  }

  if (owner.id !== principal.effectiveOrgId) {
    const allowed = await assertCrossOrgWriteAccess(dataSource, principal, owner.id, opts.res)
    if (!allowed) {
      return null
    }
  }

  return {
    ownerOrgId: owner.id,
    ownerOrgSlug: owner.slug,
    ownerName: owner.name,
    ownerEhrSystem: owner.ehrSystem ?? null,
    ownerEhrPracticeId: owner.ehrPracticeId ?? null,
    ownerType: owner.type,
    isPractice: isPracticeOrgTypeCode(owner.type),
    scope,
  }
}

/** Network-scoped owner: self when it is a Network, else the single SS coverage Network. */
function resolveNetworkWideOwner(scope: OpsScopeResolution): OpsScopeOrg | null {
  if (scope.self.type === NETWORK_ORG_TYPE) {
    return scope.self
  }
  if (scope.coverageNetworks.length === 1) {
    return scope.coverageNetworks[0]!
  }
  return null
}

/**
 * Pure, `res`-free check for IWMS writes in an org that `X-Org-Context` switched to.
 * Preserves the exact 403 problem body (including `readable` / `slug` extension).
 */
export async function checkEffectiveOrgWriteAccess(
  dataSource: DataSource,
  principal: Principal,
): Promise<ProblemResult | null> {
  if (principal.effectiveOrgId === principal.orgId || isOperator(principal)) {
    return null
  }
  const admission = await effectiveOrgAdmission(dataSource, principal)
  return operationalWriteProblem(dataSource, principal.orgType, admission, principal.effectiveOrgId)
}

/**
 * IWMS writes in an org that `X-Org-Context` switched to.
 * The admission is the uncapped grant merged with the home financial tree.
 * Portfolio and holding need `full`. A stakeholder-reached org, including
 * one reached only by a grant, stays read-only.
 * A support-service caller needs any grant that is not stakeholder-reached.
 * Contacts, vendors, documents, and org profile call this on its own.
 */
export async function assertEffectiveOrgWriteAccess(
  dataSource: DataSource,
  principal: Principal,
  res: Response,
): Promise<boolean> {
  const denied = await checkEffectiveOrgWriteAccess(dataSource, principal)
  if (denied == null) return true
  sendProblemResult(res, denied)
  return false
}

/** Pure, `res`-free cross-org write check shared by IWMS writers and staff licensure. */
export async function checkCrossOrgWriteAccess(
  dataSource: DataSource,
  principal: Principal,
  targetOrgId: number,
): Promise<ProblemResult | null> {
  return checkWriteEdge(
    dataSource,
    principal,
    { orgId: principal.effectiveOrgId, orgType: principal.effectiveOrgType },
    targetOrgId,
  )
}

/** IWMS and org-host external credentials. Do not reuse on CDR, Bullseye, chart, or guest routes. */
export async function assertCrossOrgWriteAccess(
  dataSource: DataSource,
  principal: Principal,
  targetOrgId: number,
  res: Response,
): Promise<boolean> {
  const denied = await checkCrossOrgWriteAccess(dataSource, principal, targetOrgId)
  if (denied == null) return true
  sendProblemResult(res, denied)
  return false
}

async function checkWriteEdge(
  dataSource: DataSource,
  principal: Principal,
  source: { orgId: number; orgType: number },
  targetOrgId: number,
): Promise<ProblemResult | null> {
  if (isOperator(principal)) {
    return null
  }
  const homeTree = await ensureHomeFinancialTree(dataSource, principal)
  const slice = sliceFinancialTree(homeTree, source.orgId)
  const resolved = await resolveMergedOrgAdmission(dataSource, {
    sourceOrgId: source.orgId,
    targetOrgId,
    isAdmin: principal.isAdmin,
    isPlatformAdmin: isOperator(principal),
    financialNode: slice.nodesByOrgId.get(targetOrgId) ?? null,
  })
  return operationalWriteProblem(dataSource, source.orgType, resolved.admission, targetOrgId)
}

async function effectiveOrgAdmission(
  dataSource: DataSource,
  principal: Principal,
): Promise<MergedOrgAdmission | null> {
  const stored = principal.effectiveOrgAdmission
  if (stored != null && stored.targetOrgId === principal.effectiveOrgId) {
    return stored.admission
  }
  const resolved = await resolveMergedOrgAdmission(dataSource, {
    sourceOrgId: principal.orgId,
    targetOrgId: principal.effectiveOrgId,
    isAdmin: principal.isAdmin,
    isPlatformAdmin: isOperator(principal),
    tree: principal.homeFinancialTree,
  })
  if (resolved.tree != null) {
    principal.homeFinancialTree = resolved.tree
  }
  principal.effectiveOrgAdmission = {
    targetOrgId: principal.effectiveOrgId,
    admission: resolved.admission,
  }
  return resolved.admission
}

async function ensureHomeFinancialTree(
  dataSource: DataSource,
  principal: Principal,
): Promise<AuthorizedFinancialTree> {
  if (principal.homeFinancialTree != null) {
    return principal.homeFinancialTree
  }
  const tree = await new VcpOrgRollupService(dataSource).authorizedFinancialTree(principal.orgId, {
    isAdmin: principal.isAdmin,
  })
  principal.homeFinancialTree = tree
  return tree
}

export function crossOrgWriteDeniedProblem(opts?: {
  supportService?: boolean
  readableSlug?: string
}): ProblemResult {
  return problemResult(
    403,
    PROBLEM_TYPES.crossOrgDenied,
    'Cross-organization access denied',
    opts?.supportService
      ? 'Access to the target practice is required to create or update operational records there'
      : 'Full access to the target practice is required to create or update operational records there',
    opts?.readableSlug != null ? { readable: true, slug: opts.readableSlug } : undefined,
  )
}

async function operationalWriteProblem(
  dataSource: DataSource,
  callerOrgType: number,
  admission: MergedOrgAdmission | null,
  targetOrgId: number,
): Promise<ProblemResult | null> {
  const supportServiceCaller = callerOrgType === SUPPORT_SERVICE_ORG_TYPE
  if (!operationalAdmissionDeniesWrite(admission, supportServiceCaller)) {
    return null
  }
  const readableNotWritable =
    admission != null &&
    admission.stakeholderReadOnly !== true &&
    !supportServiceCaller &&
    admission.accessLevel !== 'full'
  let slug: string | undefined
  if (readableNotWritable) {
    const org = await dataSource.getRepository(Org).findOne({
      where: { id: targetOrgId },
      select: ['id', 'slug'],
    })
    if (org != null && org.slug.length > 0) slug = org.slug
  }
  return crossOrgWriteDeniedProblem({
    supportService: supportServiceCaller && admission?.stakeholderReadOnly !== true,
    readableSlug: slug,
  })
}

/** Load owner slug/name map for a set of org ids (list enrichment). */
export type OrgOwnerLabel = {
  slug: string
  name: string
  ehrSystem: number | null
  ehrPracticeId: string | null
}

export async function loadOrgOwnerLabels(
  dataSource: DataSource,
  orgIds: number[],
): Promise<Map<number, OrgOwnerLabel>> {
  const map = new Map<number, OrgOwnerLabel>()
  if (orgIds.length === 0) return map
  const unique = [...new Set(orgIds)]
  const rows = await dataSource.getRepository(Org).find({
    where: unique.map((id) => ({ id })),
    select: ['id', 'slug', 'name', 'ehrSystem', 'ehrPracticeId'],
  })
  for (const r of rows) {
    map.set(r.id, {
      slug: r.slug,
      name: r.name,
      ehrSystem: r.ehrSystem,
      ehrPracticeId: r.ehrPracticeId,
    })
  }
  return map
}

/**
 * Resolve practice org ids from slugs, restricted to the reachable practice set
 * (plus self when self is a practice).
 */
export async function resolveAppliesToPracticeIds(
  _dataSource: DataSource,
  scope: OpsScopeResolution,
  slugs: string[],
  res: Response,
): Promise<number[] | null> {
  if (slugs.length === 0) return []
  const unique = [...new Set(slugs)]
  const bySlug = new Map<string, OpsScopeOrg>()
  for (const p of scope.practices) {
    bySlug.set(p.slug, p)
  }
  if (isPracticeOrgTypeCode(scope.self.type)) {
    bySlug.set(scope.self.slug, scope.self)
  }
  const ids: number[] = []
  for (const slug of unique) {
    const p = bySlug.get(slug)
    if (p == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, `Practice not found: ${slug}`)
      return null
    }
    ids.push(p.id)
  }
  return ids
}

/** Resolve a location slug owned by a specific org (practice). */
export async function resolveLocationIdForOwner(
  dataSource: DataSource,
  ownerOrgId: number,
  slug: string | null | undefined,
  res: Response,
): Promise<{ ok: true; locationId: number | null | undefined } | { ok: false }> {
  if (slug === undefined) return { ok: true, locationId: undefined }
  if (slug === null) return { ok: true, locationId: null }
  const loc = await dataSource.getRepository(Location).findOne({
    where: { slug, orgId: ownerOrgId, deactivatedAt: IsNull() },
    select: ['id'],
  })
  if (loc == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, `Location not found: ${slug}`)
    return { ok: false }
  }
  return { ok: true, locationId: loc.id }
}

/** Resolve location slugs owned by a specific org (practice). */
export async function resolveLocationIdsForOwner(
  dataSource: DataSource,
  ownerOrgId: number,
  slugs: string[],
  res: Response,
): Promise<number[] | null> {
  if (slugs.length === 0) return []
  const unique = [...new Set(slugs)]
  const found = await dataSource.getRepository(Location).find({
    where: { orgId: ownerOrgId, slug: In(unique), deactivatedAt: IsNull() },
    select: ['id', 'slug'],
  })
  const bySlug = new Map(found.map((l) => [l.slug, l.id] as const))
  for (const slug of unique) {
    if (!bySlug.has(slug)) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, `Location not found: ${slug}`)
      return null
    }
  }
  return unique.map((s) => bySlug.get(s)!)
}

/**
 * Lookup location refs without writing HTTP errors (for per-row import).
 * Match order per ref: slug exact → internalCode exact → case-insensitive exact name.
 */
export async function lookupLocationIdsByReference(
  dataSource: DataSource,
  ownerOrgId: number,
  refs: string[],
): Promise<
  { ok: true; ids: number[]; slugs: string[] } | { ok: false; message: string; status: 400 | 404 }
> {
  if (refs.length === 0) return { ok: true, ids: [], slugs: [] }

  const found = await dataSource.getRepository(Location).find({
    where: { orgId: ownerOrgId, deactivatedAt: IsNull() },
    select: ['id', 'slug', 'name', 'internalCode'],
  })

  const bySlug = new Map<string, { id: number; slug: string }>()
  const byInternalCode = new Map<string, { id: number; slug: string }>()
  const byNameLower = new Map<string, Array<{ id: number; slug: string; name: string }>>()

  for (const l of found) {
    bySlug.set(l.slug, { id: l.id, slug: l.slug })
    if (l.internalCode != null && l.internalCode !== '') {
      byInternalCode.set(l.internalCode, { id: l.id, slug: l.slug })
    }
    const key = l.name.trim().toLowerCase()
    const list = byNameLower.get(key)
    const entry = { id: l.id, slug: l.slug, name: l.name }
    if (list != null) list.push(entry)
    else byNameLower.set(key, [entry])
  }

  const ids: number[] = []
  const slugs: string[] = []

  for (const ref of refs) {
    const slugHit = bySlug.get(ref)
    if (slugHit != null) {
      ids.push(slugHit.id)
      slugs.push(slugHit.slug)
      continue
    }
    const codeHit = byInternalCode.get(ref)
    if (codeHit != null) {
      ids.push(codeHit.id)
      slugs.push(codeHit.slug)
      continue
    }
    const nameHits = byNameLower.get(ref.trim().toLowerCase()) ?? []
    if (nameHits.length > 1) {
      return {
        ok: false,
        status: 400,
        message: `Multiple locations match name: ${ref}`,
      }
    }
    if (nameHits.length === 1) {
      ids.push(nameHits[0]!.id)
      slugs.push(nameHits[0]!.slug)
      continue
    }
    return { ok: false, status: 404, message: `Location not found: ${ref}` }
  }

  return { ok: true, ids, slugs }
}

/**
 * Resolve location refs owned by a practice: slug (exact), internalCode (exact),
 * or case-insensitive exact name. Ambiguous name matches → 400. Preserves ref order.
 */
export async function resolveLocationIdsByReference(
  dataSource: DataSource,
  ownerOrgId: number,
  refs: string[],
  res: Response,
): Promise<{ ok: true; ids: number[]; slugs: string[] } | { ok: false }> {
  const result = await lookupLocationIdsByReference(dataSource, ownerOrgId, refs)
  if (!result.ok) {
    if (result.status === 400) {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'Ambiguous location reference',
        result.message,
      )
    } else {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, result.message)
    }
    return { ok: false }
  }
  return result
}

/**
 * Resolve location slugs that may belong to any org in `allowedOrgIds`
 * (network-owned equipment allocating across portfolio practices).
 */
export async function resolveLocationIdsInScope(
  dataSource: DataSource,
  allowedOrgIds: number[],
  slugs: string[],
  res: Response,
): Promise<number[] | null> {
  if (slugs.length === 0) return []
  const unique = [...new Set(slugs)]
  const found = await dataSource.getRepository(Location).find({
    where: { orgId: In(allowedOrgIds), slug: In(unique), deactivatedAt: IsNull() },
    select: ['id', 'slug'],
  })
  const bySlug = new Map(found.map((l) => [l.slug, l.id] as const))
  for (const slug of unique) {
    if (!bySlug.has(slug)) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, `Location not found: ${slug}`)
      return null
    }
  }
  return unique.map((s) => bySlug.get(s)!)
}
