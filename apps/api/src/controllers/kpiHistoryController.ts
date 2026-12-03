import type { RequestHandler } from 'express'
import {
  isPracticeOrgTypeCode,
  kpiHistoryTreeResponse,
  type KpiHistoryResponse,
} from '@quiver/types'
import type { DataSource } from 'typeorm'
import { PROBLEM_TYPES, sendInternalProblem, sendProblem } from '../middleware/problemJson'
import { isOperator } from '../services/authz/operatorAccess'
import {
  assertNonclinicalAccess,
  sendOutOfUnitScopeNotFound,
} from '../services/authz/resolveNonclinicalScope'
import {
  isGrantedInAccess,
  resolveEffectiveFeatures,
} from '../services/featureAccess/resolveEffectiveFeatures'
import {
  assignedFinancialPracticeOrgIds,
  serveKpiHistory,
} from '../services/kpiHistory/kpiHistoryServe'
import { loadKpiHistoryMembership } from '../services/kpiHistory/kpiHistoryScopeService'

export const KPI_HISTORY_NOT_FOUND_TITLE = 'Not found'

function portfolioMissing(
  orgType: number,
  access: Parameters<typeof isGrantedInAccess>[0],
): boolean {
  return (
    !isPracticeOrgTypeCode(orgType) && !isGrantedInAccess(access, 'financial.dashboard.portfolio')
  )
}

function problemTitle(code: 'invalid_scope' | 'unknown_kpi' | 'invalid_end_month'): string {
  if (code === 'unknown_kpi') return 'Unknown kpiId'
  if (code === 'invalid_end_month') return 'Invalid endMonth'
  return 'Invalid scope'
}

export function createKpiHistoryController(
  dataSource: DataSource,
  options?: {
    sessionSecret?: string
    measure?: (body: KpiHistoryResponse) => number
    now?: () => Date
  },
): {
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
        assignedPracticeOrgIds: await assignedFinancialPracticeOrgIds(
          dataSource,
          principal,
          access,
        ),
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
      const assistant = principal.authn?.method === 'assistant_bearer'
      const measure =
        assistant && options?.measure != null
          ? options.measure
          : (body: KpiHistoryResponse) => JSON.stringify(body).length
      const result = await serveKpiHistory(
        dataSource,
        principal,
        req.query as Record<string, unknown>,
        {
          sessionSecret: options?.sessionSecret,
          measure,
          now: options?.now,
        },
      )
      if (!result.ok) {
        if (result.code === 'not_found') {
          sendOutOfUnitScopeNotFound(res, KPI_HISTORY_NOT_FOUND_TITLE)
          return
        }
        if (result.code === 'internal') {
          sendInternalProblem(res, 'Internal error')
          return
        }
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, problemTitle(result.code))
        return
      }
      res.json(result.body)
    },
  }
}
