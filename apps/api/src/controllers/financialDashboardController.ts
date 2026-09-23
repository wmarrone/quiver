import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import {
  FINANCIAL_DASHBOARD_VIEWS,
  isFinancialLedgerKind,
  isFinancialWorklistKind,
  type FinancialDashboardView,
} from '@quiver/types'
import { FINANCIAL_DASHBOARD_AUDIT_ACTIONS } from '../audit/financialDashboardAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { assertNonclinicalAccess } from '../services/authz/resolveNonclinicalScope'
import { FinancialDashboardLocationNotInScopeError } from '../services/financial/financialCatalog'
import { resolveFinancialDashboardScope } from '../services/financial/financialDashboardScope'
import { FinancialMonthToDateService } from '../services/financial/financialMonthToDateService'
import type { PlatformSettingsService } from '../services/platformSettings/PlatformSettingsService'
import { VcpOrgRollupService } from '../services/vcp/vcpOrgRollupService'
import { parseOffsetListQuery } from '../util/offsetListQuery'

const WORKLIST_SORT_KEYS = ['amountCents'] as const
const LEDGER_SORT_KEYS = ['amountCents'] as const
const OPPORTUNITY_VISIT_SORT_KEYS = ['scheduledAt'] as const

function viewFromParam(raw: string | undefined): FinancialDashboardView | null {
  if (raw != null && (FINANCIAL_DASHBOARD_VIEWS as readonly string[]).includes(raw)) {
    return raw as FinancialDashboardView
  }
  return null
}

export function createFinancialDashboardController(
  dataSource: DataSource,
  platformSettings: PlatformSettingsService,
  deps?: {
    service?: FinancialMonthToDateService
    rollupService?: VcpOrgRollupService
  },
): {
  getMonthToDate: RequestHandler
  getForecast: RequestHandler
  getWorklist: RequestHandler
  getLedger: RequestHandler
  getOpportunityVisits: RequestHandler
} {
  const service = deps?.service ?? new FinancialMonthToDateService(dataSource)
  const rollupService = deps?.rollupService ?? new VcpOrgRollupService(dataSource)

  async function withScope(
    req: Request,
    res: Response,
    run: (args: {
      view: FinancialDashboardView
      catalogOrgId: number
      locationIds?: number[]
      practiceSlug?: string
    }) => Promise<void>,
  ): Promise<void> {
    const p = req.principal
    if (p == null) return
    if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
      return
    }
    const view = viewFromParam(
      typeof req.params.view === 'string' ? req.params.view : undefined,
    )
    if (view == null) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const scoped = await resolveFinancialDashboardScope({
      req,
      res,
      dataSource,
      rollupService,
      effectiveOrgId: p.effectiveOrgId,
      nonclinicalScope: p.nonclinicalScope,
    })
    if (!scoped.ok) return
    const practiceSlug =
      typeof req.query.practiceSlug === 'string' && req.query.practiceSlug.length > 0
        ? req.query.practiceSlug
        : undefined
    try {
      await run({
        view,
        catalogOrgId: scoped.focusOrgId ?? p.effectiveOrgId,
        locationIds: scoped.locationIds,
        practiceSlug,
      })
    } catch (err) {
      if (err instanceof FinancialDashboardLocationNotInScopeError) {
        sendProblem(
          res,
          404,
          PROBLEM_TYPES.notFound,
          'Location not found',
          'locationId is not part of this practice rollup',
        )
        return
      }
      throw err
    }
  }

  return {
    getMonthToDate: async (req, res) => {
      await withScope(req, res, async ({ view, catalogOrgId, locationIds }) => {
        const result = await service.getMonthToDate(catalogOrgId, view, { locationIds })
        res.json(result)
      })
    },
    getForecast: async (req, res) => {
      await withScope(req, res, async ({ view, catalogOrgId, locationIds }) => {
        const result = await service.getForecast(catalogOrgId, view, { locationIds })
        res.json(result)
      })
    },
    getWorklist: async (req, res) => {
      await withScope(req, res, async ({ view, catalogOrgId, locationIds, practiceSlug }) => {
        const p = req.principal
        if (p == null) return
        const rawKind = typeof req.query.kind === 'string' ? req.query.kind : ''
        if (!isFinancialWorklistKind(rawKind)) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid kind',
            'kind must be undelivered-devices, stuck-appointments, or missing-serial',
          )
          return
        }
        const paging = parseOffsetListQuery(req.query as Record<string, unknown>, WORKLIST_SORT_KEYS, {
          sort: 'amountCents',
          order: 'DESC',
        })
        if (!paging.ok) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid paging', paging.message)
          return
        }
        const effective = await platformSettings.getEffective()
        const result = await service.getWorklist(
          catalogOrgId,
          view,
          effective.suno.appBaseUrl,
          {
            kind: rawKind,
            page: paging.value.page,
            pageSize: paging.value.pageSize,
            order: paging.value.order,
          },
          { locationIds },
        )
        if (req.audit != null) {
          await req.audit.log(
            {
              action: FINANCIAL_DASHBOARD_AUDIT_ACTIONS.worklistRead,
              resourceType: 'financial_dashboard_worklist',
              resourceId: p.effectiveOrgId,
              details: {
                view,
                kind: rawKind,
                page: paging.value.page,
                pageSize: paging.value.pageSize,
                ...(practiceSlug != null ? { practiceSlug } : {}),
              },
            },
            p,
          )
        }
        res.json(result)
      })
    },
    getLedger: async (req, res) => {
      await withScope(req, res, async ({ view, catalogOrgId, locationIds, practiceSlug }) => {
        const p = req.principal
        if (p == null) return
        const rawKind = typeof req.query.kind === 'string' ? req.query.kind : ''
        if (!isFinancialLedgerKind(rawKind)) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid kind',
            'kind must be invoiced, delivered, collected, draft-payments, refunds, billing-queue, or upcoming-invoiced',
          )
          return
        }
        const paging = parseOffsetListQuery(
          req.query as Record<string, unknown>,
          LEDGER_SORT_KEYS,
          {
            sort: 'amountCents',
            order: 'DESC',
          },
          { allowAll: true },
        )
        if (!paging.ok) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid paging', paging.message)
          return
        }
        const effective = await platformSettings.getEffective()
        const result = await service.getLedger(
          catalogOrgId,
          view,
          effective.suno.appBaseUrl,
          {
            kind: rawKind,
            page: paging.value.page,
            pageSize: paging.value.pageSize,
            order: paging.value.order,
            all: paging.value.all,
          },
          { locationIds },
        )
        if (req.audit != null) {
          await req.audit.log(
            {
              action: FINANCIAL_DASHBOARD_AUDIT_ACTIONS.ledgerRead,
              resourceType: 'financial_dashboard_ledger',
              resourceId: p.effectiveOrgId,
              details: {
                view,
                kind: rawKind,
                page: paging.value.page,
                pageSize: paging.value.all === true ? 'all' : paging.value.pageSize,
                ...(practiceSlug != null ? { practiceSlug } : {}),
              },
            },
            p,
          )
        }
        res.json(result)
      })
    },
    getOpportunityVisits: async (req, res) => {
      await withScope(req, res, async ({ view, catalogOrgId, locationIds, practiceSlug }) => {
        const p = req.principal
        if (p == null) return
        const paging = parseOffsetListQuery(
          req.query as Record<string, unknown>,
          OPPORTUNITY_VISIT_SORT_KEYS,
          { sort: 'scheduledAt', order: 'ASC' },
        )
        if (!paging.ok) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid paging', paging.message)
          return
        }
        const effective = await platformSettings.getEffective()
        const result = await service.getOpportunityVisits(
          catalogOrgId,
          view,
          effective.suno.appBaseUrl,
          {
            page: paging.value.page,
            pageSize: paging.value.pageSize,
            order: paging.value.order,
          },
          { locationIds },
        )
        if (req.audit != null) {
          await req.audit.log(
            {
              action: FINANCIAL_DASHBOARD_AUDIT_ACTIONS.opportunityVisitsRead,
              resourceType: 'financial_dashboard_opportunity_visits',
              resourceId: p.effectiveOrgId,
              details: {
                view,
                page: paging.value.page,
                pageSize: paging.value.pageSize,
                ...(practiceSlug != null ? { practiceSlug } : {}),
              },
            },
            p,
          )
        }
        res.json(result)
      })
    },
  }
}
