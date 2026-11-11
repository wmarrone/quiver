import type { RequestHandler } from 'express'
import { kpiHistoryQuery, kpiHistoryTreeResponse } from '@quiver/types'
import { isPracticeOrgTypeCode } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { isOperator } from '../services/authz/operatorAccess'
import {
  assertNonclinicalAccess,
  sendOutOfUnitScopeNotFound,
} from '../services/authz/resolveNonclinicalScope'
import {
  isGrantedInAccess,
  resolveEffectiveFeatures,
} from '../services/featureAccess/resolveEffectiveFeatures'
import { readKpiHistory } from '../services/kpiHistory/kpiHistoryReadService'
import { resolveKpiHistorySelection } from '../services/kpiHistory/kpiHistoryTree'
import { loadKpiHistoryMembership } from '../services/kpiHistory/kpiHistoryScopeService'
import { parseOrgScopeNodeList } from '../services/orgScope/buildOrgScopeTree'
import { referenceWallMonth } from '../services/vcp/vcpTrailingWindow'
import { KPI_HISTORY_GROUPS } from '@quiver/definitions'

function lastCompletedMonth(asOf = new Date()): { year: number; month: number } {
  const wall = referenceWallMonth(asOf)
  const index = wall.year * 12 + (wall.month - 1) - 1
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

function queryStrings(query: Record<string, unknown>): Record<string, string> | null {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(query)) {
    if (typeof value !== 'string') return null
    out[key] = value
  }
  return out
}

function portfolioMissing(
  orgType: number,
  access: Parameters<typeof isGrantedInAccess>[0],
): boolean {
  return (
    !isPracticeOrgTypeCode(orgType) && !isGrantedInAccess(access, 'financial.dashboard.portfolio')
  )
}

export function createKpiHistoryController(dataSource: DataSource): {
  getHistory: RequestHandler
  getTree: RequestHandler
} {
  return {
    getTree: async (req, res) => {
      const principal = req.principal
      if (principal == null) return
      if (!(await assertNonclinicalAccess(principal.nonclinicalScope, res, { req, principal }))) {
        return
      }
      const access = await resolveEffectiveFeatures(dataSource, principal)
      if (portfolioMissing(principal.effectiveOrgType, access)) {
        res.json({ nodes: [], defaultSelection: [] })
        return
      }
      const membership = await loadKpiHistoryMembership(dataSource, {
        homeOrgId: principal.orgId,
        effectiveOrgId: principal.effectiveOrgId,
        effectiveOrgType: principal.effectiveOrgType,
        hasPortfolio: isGrantedInAccess(access, 'financial.dashboard.portfolio'),
        nonclinicalScope: principal.nonclinicalScope,
        operatorGrant: isOperator(principal),
      })
      res.json(
        kpiHistoryTreeResponse.parse({
          nodes: membership.catalog.nodes,
          defaultSelection: membership.catalog.defaultSelection,
        }),
      )
    },
    getHistory: async (req, res) => {
      const principal = req.principal
      if (principal == null) return
      if (!(await assertNonclinicalAccess(principal.nonclinicalScope, res, { req, principal }))) {
        return
      }
      const raw = queryStrings(req.query as Record<string, unknown>)
      const parsed = raw == null ? null : kpiHistoryQuery.safeParse(raw)
      if (parsed == null || !parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid scope')
        return
      }
      const query = parsed.data
      const count = query.months ?? 13
      let end: { year: number; month: number } | undefined
      if (query.endMonth != null) {
        const year = Number(query.endMonth.slice(0, 4))
        const month = Number(query.endMonth.slice(5, 7))
        const last = lastCompletedMonth()
        const afterLast = year > last.year || (year === last.year && month > last.month)
        if (afterLast) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid endMonth')
          return
        }
        end = { year, month }
      }
      const includeCurrent = query.includeCurrentMonth === 'true'
      if (includeCurrent && end != null) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid endMonth')
        return
      }
      const kpiId = query.kpiId
      if (kpiId != null && !KPI_HISTORY_GROUPS.some((group) => group.id === kpiId)) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Unknown kpiId')
        return
      }
      const access = await resolveEffectiveFeatures(dataSource, principal)
      const hasPortfolio = isGrantedInAccess(access, 'financial.dashboard.portfolio')
      if (portfolioMissing(principal.effectiveOrgType, access)) {
        sendOutOfUnitScopeNotFound(res)
        return
      }
      const nodeIds = query.nodes == null ? undefined : parseOrgScopeNodeList(query.nodes)
      if (nodeIds === null) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid scope')
        return
      }
      const membership = await loadKpiHistoryMembership(dataSource, {
        homeOrgId: principal.orgId,
        effectiveOrgId: principal.effectiveOrgId,
        effectiveOrgType: principal.effectiveOrgType,
        hasPortfolio,
        nonclinicalScope: principal.nonclinicalScope,
        operatorGrant: isOperator(principal),
      })
      const resolved = resolveKpiHistorySelection(membership.catalog, nodeIds)
      if (!resolved.ok) {
        if (resolved.code === 'bad_request') {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid scope')
          return
        }
        sendOutOfUnitScopeNotFound(res)
        return
      }
      const body = await readKpiHistory(dataSource, resolved.scope, {
        count,
        end,
        includeCurrent,
        includeBreakdown: query.includeBreakdown === 'true',
        breakdownScopes: query.includeBreakdown === 'true' ? resolved.parts : undefined,
        kpiId,
        homeOrgId: principal.orgId,
      })
      res.json(body)
    },
  }
}
