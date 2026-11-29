import type { Request, RequestHandler, Response } from 'express'
import { In, IsNull, type DataSource } from 'typeorm'
import {
  FINANCIAL_DASHBOARD_VIEWS,
  isFinancialLedgerKind,
  isFinancialWorklistKind,
  type FinancialDashboardView,
} from '@quiver/types'
import { FINANCIAL_DASHBOARD_AUDIT_ACTIONS } from '../audit/financialDashboardAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { assertNonclinicalAccess } from '../services/authz/resolveNonclinicalScope'
import { enforcePhiAccess } from '../services/authz/withinOrg'
import { Location } from '../entities/Location'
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
      homeOrgId: number
      locationIds?: number[]
      practiceSlug?: string
    }) => Promise<void>,
    opts?: { portfolioPatientDetail?: boolean },
  ): Promise<void> {
    const p = req.principal
    if (p == null) return
    if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
      return
    }
    const view = viewFromParam(typeof req.params.view === 'string' ? req.params.view : undefined)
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
      homeOrgId: p.orgId,
      nonclinicalScope: p.nonclinicalScope,
      principal: p,
    })
    if (!scoped.ok) return
    let locationIds = scoped.locationIds
    if (opts?.portfolioPatientDetail === true && view === 'portfolio') {
      const gated = await gatePortfolioPatientDetail({
        req,
        res,
        dataSource,
        rollupService,
        homeOrgId: p.orgId,
        isAdmin: p.isAdmin,
        effectiveOrgId: p.effectiveOrgId,
        focusOrgId: scoped.focusOrgId,
        locationIds,
      })
      if (gated == null) return
      locationIds = gated.locationIds
    }
    const practiceSlug =
      typeof req.query.practiceSlug === 'string' && req.query.practiceSlug.length > 0
        ? req.query.practiceSlug
        : undefined
    try {
      await run({
        view,
        catalogOrgId: scoped.focusOrgId ?? p.effectiveOrgId,
        homeOrgId: p.orgId,
        locationIds,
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
      await withScope(req, res, async ({ view, catalogOrgId, homeOrgId, locationIds }) => {
        const result = await service.getMonthToDate(catalogOrgId, view, { locationIds, homeOrgId })
        res.json(result)
      })
    },
    getForecast: async (req, res) => {
      await withScope(req, res, async ({ view, catalogOrgId, homeOrgId, locationIds }) => {
        const result = await service.getForecast(catalogOrgId, view, { locationIds, homeOrgId })
        res.json(result)
      })
    },
    getWorklist: async (req, res) => {
      await withScope(
        req,
        res,
        async ({ view, catalogOrgId, homeOrgId, locationIds, practiceSlug }) => {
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
          const paging = parseOffsetListQuery(
            req.query as Record<string, unknown>,
            WORKLIST_SORT_KEYS,
            {
              sort: 'amountCents',
              order: 'DESC',
            },
          )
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
            { locationIds, homeOrgId },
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
        },
        { portfolioPatientDetail: true },
      )
    },
    getLedger: async (req, res) => {
      await withScope(
        req,
        res,
        async ({ view, catalogOrgId, homeOrgId, locationIds, practiceSlug }) => {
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
            { locationIds, homeOrgId },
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
        },
        { portfolioPatientDetail: true },
      )
    },
    getOpportunityVisits: async (req, res) => {
      await withScope(
        req,
        res,
        async ({ view, catalogOrgId, homeOrgId, locationIds, practiceSlug }) => {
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
            { locationIds, homeOrgId },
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
        },
        { portfolioPatientDetail: true },
      )
    },
  }
}

const PHI_TITLE = 'PHI access not available in this organization context'
const PHI_DETAIL =
  'This session cannot access protected health information while viewing this organization. Use financial or aggregate views instead.'

function sendPhiRestricted(res: Response): void {
  sendProblem(res, 403, PROBLEM_TYPES.phiRestrictedContext, PHI_TITLE, PHI_DETAIL)
}

/**
 * Portfolio patient routes resolve scope first. The tree is the caller's home
 * org, so a switch into a practice keeps the stakeholder path. A
 * stakeholder-reached practice is 403 and writes no denial audit. A portfolio
 * or holding path then runs `enforcePhiAccess`. An unscoped mixed tree keeps
 * portfolio rows and drops stakeholder-reached practices, including
 * unattributed location 0, because a null location is not tied to one practice.
 * A practiceSlug already names one owned practice, so that list keeps the
 * scope's location filter and its unattributed lines. A switch into a
 * stakeholder-reached org is 403 with no denial audit even when the home
 * tree also contains a portfolio practice.
 */
async function gatePortfolioPatientDetail(args: {
  req: Request
  res: Response
  dataSource: DataSource
  rollupService: VcpOrgRollupService
  homeOrgId: number
  isAdmin: boolean
  effectiveOrgId: number
  focusOrgId?: number
  locationIds?: number[]
}): Promise<{ locationIds?: number[] } | null> {
  const tree =
    args.effectiveOrgId === args.homeOrgId
      ? await args.rollupService.authorizedFinancialTree(args.homeOrgId, {
          isAdmin: args.isAdmin,
        })
      : await args.rollupService.financialTreeForViewer(args.homeOrgId, args.effectiveOrgId, {
          isAdmin: args.isAdmin,
        })
  if (args.req.principal?.authn?.method === 'assistant_bearer') {
    if (!(await enforcePhiAccess(args.req, args.res))) return null
  }
  const restricted = (orgId: number): boolean => {
    const node = tree.nodesByOrgId.get(orgId)
    return node != null && node.canAccessPhi === false
  }
  if (args.focusOrgId != null && restricted(args.focusOrgId)) {
    sendPhiRestricted(args.res)
    return null
  }
  if (restricted(args.effectiveOrgId)) {
    sendPhiRestricted(args.res)
    return null
  }
  if (args.focusOrgId != null) {
    if (!(await enforcePhiAccess(args.req, args.res))) return null
    return { locationIds: args.locationIds }
  }
  if (args.locationIds != null && args.locationIds.length > 0) {
    const locs = await args.dataSource.getRepository(Location).find({
      where: { id: In(args.locationIds), deactivatedAt: IsNull() },
      select: ['id', 'orgId'],
    })
    if (locs.length > 0 && locs.every((loc) => restricted(loc.orgId))) {
      sendPhiRestricted(args.res)
      return null
    }
    if (locs.some((loc) => restricted(loc.orgId))) {
      if (!(await enforcePhiAccess(args.req, args.res))) return null
      return { locationIds: locs.filter((loc) => !restricted(loc.orgId)).map((loc) => loc.id) }
    }
    if (!(await enforcePhiAccess(args.req, args.res))) return null
    return { locationIds: args.locationIds }
  }
  const restrictedIds = tree.orgIds.filter(restricted)
  if (restrictedIds.length > 0 && restrictedIds.length === tree.orgIds.length) {
    sendPhiRestricted(args.res)
    return null
  }
  if (!(await enforcePhiAccess(args.req, args.res))) return null
  if (restrictedIds.length === 0) return { locationIds: args.locationIds }
  const allowed = tree.orgIds.filter((id) => !restricted(id))
  const locs = await args.dataSource.getRepository(Location).find({
    where: { orgId: In(allowed), deactivatedAt: IsNull() },
    select: ['id'],
  })
  return { locationIds: locs.map((loc) => loc.id) }
}
