import { KPI_HISTORY_GROUPS, kpiHistoryGroup } from '@quiver/definitions'
import {
  isPracticeOrgTypeCode,
  kpiHistoryQuery,
  type FeatureAccessResponse,
  type KpiHistoryQuery,
  type KpiHistoryResponse,
} from '@quiver/types'
import type { DataSource } from 'typeorm'
import { isOperator } from '../authz/operatorAccess'
import {
  isGrantedInAccess,
  resolveEffectiveFeatures,
} from '../featureAccess/resolveEffectiveFeatures'
import { resolveAssignedPracticesForAny } from '../featureAccess/resolveAssignedPractices'
import { parseOrgScopeNodeList } from '../orgScope/buildOrgScopeTree'
import { referenceWallMonth } from '../vcp/vcpTrailingWindow'
import type { Principal } from '../../types/principal'

const FINANCIAL_PERSON_KEYS = [
  'financial.dashboard.practice',
  'financial.dashboard.portfolio',
  'vcp.calculator',
  'vcp.planner',
] as const

/** Undefined means practice scope does not narrow this request. */
export async function assignedFinancialPracticeOrgIds(
  dataSource: DataSource,
  principal: Principal,
  access: FeatureAccessResponse,
): Promise<number[] | undefined> {
  const scope = await resolveAssignedPracticesForAny(
    dataSource,
    principal,
    FINANCIAL_PERSON_KEYS,
    async (key) => isGrantedInAccess(access, key),
  )
  if (scope.kind === 'unrestricted') return undefined
  if (scope.kind === 'none') return []
  return scope.practiceOrgIds
}
import {
  decodeKpiHistoryCursor,
  kpiHistoryMacMaterial,
  verifyKpiHistoryCursor,
  type KpiHistoryMacInput,
} from './kpiHistoryCursor'
import { historyMonths, readKpiHistory } from './kpiHistoryReadService'
import { pageHistory } from './kpiHistoryPage'
import { loadKpiHistoryMembership } from './kpiHistoryScopeService'
import { resolveKpiHistorySelection } from './kpiHistoryTree'

function queryStrings(query: Record<string, unknown>): Record<string, string> | null {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(query)) {
    if (typeof value !== 'string') return null
    out[key] = value
  }
  return out
}

function lastCompletedMonth(asOf: Date): { year: number; month: number } {
  const wall = referenceWallMonth(asOf)
  const index = wall.year * 12 + (wall.month - 1) - 1
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

function selectedKpiIds(query: KpiHistoryQuery): string[] | 'unknown' {
  const requested = query.kpiId == null ? null : query.kpiId.split(',')
  if (requested != null) {
    if (new Set(requested).size !== requested.length) return 'unknown'
    const known = new Set(KPI_HISTORY_GROUPS.map((group) => group.id))
    if (requested.some((id) => !known.has(id))) return 'unknown'
  }
  const allowed = new Set(requested ?? KPI_HISTORY_GROUPS.map((group) => group.id))
  return KPI_HISTORY_GROUPS.map((group) => group.id).filter((id) => {
    if (!allowed.has(id)) return false
    const record = kpiHistoryGroup(id)
    if (record == null) return false
    if (query.domain != null && record.domain !== query.domain) return false
    if (query.kpiClass != null && record.kpiClass !== query.kpiClass) return false
    return true
  })
}

function macInput(
  principal: Principal,
  query: KpiHistoryQuery,
  nodes: readonly string[],
  monthKeys: readonly string[],
  breakdownNodeIds: readonly string[],
): KpiHistoryMacInput {
  return {
    userId: principal.homeUserId,
    effectiveOrgId: principal.effectiveOrgId,
    nodes,
    kpiIds: query.kpiId == null ? [] : query.kpiId.split(','),
    months: query.months ?? 13,
    endMonth: query.endMonth ?? '',
    includeCurrentMonth: query.includeCurrentMonth === 'true',
    includeBreakdown: query.includeBreakdown === 'true',
    domain: query.domain ?? '',
    kpiClass: query.kpiClass ?? '',
    pageSize: query.pageSize == null ? '' : String(query.pageSize),
    monthKeys,
    breakdownNodeIds,
  }
}

function portfolioMissing(
  orgType: number,
  access: Parameters<typeof isGrantedInAccess>[0],
): boolean {
  return (
    !isPracticeOrgTypeCode(orgType) && !isGrantedInAccess(access, 'financial.dashboard.portfolio')
  )
}

/**
 * Parse, check the cursor, then the access chain, then one read.
 * A cookie call with no pageSize and no cursor stays unpaged.
 * An assistant call, and a cookie call that sends either, returns one page.
 *
 * Order, after the route's non-clinical check: query, kpi id, end month,
 * node grammar, cursor shape, portfolio when there is no cursor, membership,
 * then the cursor MAC. The MAC binds the user, the effective org, and the
 * resolved breakdown node ids, so a changed breakdown is Invalid scope.
 */
export async function serveKpiHistory(
  dataSource: DataSource,
  principal: Principal,
  rawQuery: Record<string, unknown>,
  options: {
    sessionSecret?: string
    measure: (body: KpiHistoryResponse) => number
    now?: () => Date
  },
): Promise<Awaited<ReturnType<typeof pageHistory>>> {
  const prepared = prepareKpiHistoryRead(principal, rawQuery, options)
  if (!prepared.ok) return prepared
  const access = await resolveEffectiveFeatures(dataSource, principal)
  if (prepared.cursor == null && portfolioMissing(principal.effectiveOrgType, access)) {
    return { ok: false, code: 'not_found' }
  }
  const membership = await loadKpiHistoryMembership(dataSource, {
    homeOrgId: principal.orgId,
    effectiveOrgId: principal.effectiveOrgId,
    effectiveOrgType: principal.effectiveOrgType,
    hasPortfolio: isGrantedInAccess(access, 'financial.dashboard.portfolio'),
    nonclinicalScope: principal.nonclinicalScope,
    operatorGrant: isOperator(principal),
    assignedPracticeOrgIds: await assignedFinancialPracticeOrgIds(dataSource, principal, access),
  })
  const resolved = resolveKpiHistorySelection(membership.catalog, prepared.nodeIds)
  const breakdownNodeIds =
    resolved.ok && prepared.includeBreakdown
      ? resolved.parts.map((part) => part.nodeId ?? `${part.kind}:${part.slug ?? ''}`)
      : []
  const material = kpiHistoryMacMaterial(
    macInput(
      principal,
      prepared.query,
      prepared.nodeIds ?? [],
      prepared.monthKeys,
      breakdownNodeIds,
    ),
  )
  let offset = 0
  if (prepared.cursor != null) {
    if (prepared.secret == null) return { ok: false, code: 'invalid_scope' }
    const verified = verifyKpiHistoryCursor(prepared.secret, prepared.cursor, material)
    if (verified == null) return { ok: false, code: 'invalid_scope' }
    offset = verified
  }
  if (portfolioMissing(principal.effectiveOrgType, access)) {
    return { ok: false, code: 'not_found' }
  }
  if (!resolved.ok) {
    return { ok: false, code: resolved.code === 'bad_request' ? 'invalid_scope' : 'not_found' }
  }
  if (!prepared.paged) {
    const body = await readKpiHistory(dataSource, resolved.scope, {
      count: prepared.query.months ?? 13,
      end: prepared.end,
      includeCurrent: prepared.includeCurrent,
      includeBreakdown: prepared.includeBreakdown,
      breakdownScopes: prepared.includeBreakdown ? resolved.parts : undefined,
      kpiIds: prepared.filtered ? prepared.ids : undefined,
      homeOrgId: principal.orgId,
      asOf: prepared.asOf,
    })
    return { ok: true, body }
  }
  return pageHistory({
    dataSource,
    principal,
    scope: resolved.scope,
    parts: resolved.parts,
    ids: prepared.ids,
    query: prepared.query,
    monthKeys: prepared.monthKeys,
    end: prepared.end,
    includeCurrent: prepared.includeCurrent,
    includeBreakdown: prepared.includeBreakdown,
    offset,
    secret: prepared.secret,
    material,
    measure: options.measure,
    asOf: prepared.asOf,
  })
}

function prepareKpiHistoryRead(
  principal: Principal,
  rawQuery: Record<string, unknown>,
  options: { sessionSecret?: string; now?: () => Date },
):
  | { ok: false; code: 'invalid_scope' | 'unknown_kpi' | 'invalid_end_month' }
  | {
      ok: true
      query: KpiHistoryQuery
      ids: string[]
      filtered: boolean
      paged: boolean
      end?: { year: number; month: number }
      includeCurrent: boolean
      includeBreakdown: boolean
      monthKeys: string[]
      nodeIds: string[] | undefined
      cursor: string | undefined
      secret: string | undefined
      asOf: Date
    } {
  const strings = queryStrings(rawQuery)
  const parsed = strings == null ? null : kpiHistoryQuery.safeParse(strings)
  if (parsed == null || !parsed.success) {
    const kpiOnly =
      parsed != null && parsed.error.issues.every((issue) => issue.path[0] === 'kpiId')
    return { ok: false, code: kpiOnly ? 'unknown_kpi' : 'invalid_scope' }
  }
  const query = parsed.data
  const ids = selectedKpiIds(query)
  if (ids === 'unknown') return { ok: false, code: 'unknown_kpi' }
  const asOf = options.now?.() ?? new Date()
  const includeCurrent = query.includeCurrentMonth === 'true'
  if (includeCurrent && query.endMonth != null) return { ok: false, code: 'invalid_end_month' }
  let end: { year: number; month: number } | undefined
  if (query.endMonth != null) {
    const year = Number(query.endMonth.slice(0, 4))
    const month = Number(query.endMonth.slice(5, 7))
    const last = lastCompletedMonth(asOf)
    if (year > last.year || (year === last.year && month > last.month)) {
      return { ok: false, code: 'invalid_end_month' }
    }
    end = { year, month }
  }
  const monthKeys = historyMonths({
    count: query.months ?? 13,
    end,
    includeCurrent,
    asOf,
  }).map((month) => month.key)
  const nodeIds = query.nodes == null ? undefined : parseOrgScopeNodeList(query.nodes)
  if (nodeIds === null) return { ok: false, code: 'invalid_scope' }
  const includeBreakdown = query.includeBreakdown === 'true'
  const secret =
    options.sessionSecret == null || options.sessionSecret.length === 0
      ? undefined
      : options.sessionSecret
  if (query.cursor != null && (secret == null || decodeKpiHistoryCursor(query.cursor) == null)) {
    return { ok: false, code: 'invalid_scope' }
  }
  return {
    ok: true,
    query,
    ids,
    filtered: query.kpiId != null || query.domain != null || query.kpiClass != null,
    paged:
      principal.authn?.method === 'assistant_bearer' ||
      query.pageSize != null ||
      query.cursor != null,
    end,
    includeCurrent,
    includeBreakdown,
    monthKeys,
    nodeIds,
    cursor: query.cursor,
    secret,
    asOf,
  }
}
