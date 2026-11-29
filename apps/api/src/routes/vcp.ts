import { Router, type RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { DEFINITIONS_FEATURE_KEYS, type KpiHistoryResponse } from '@quiver/types'
import { createKpiHistoryController } from '../controllers/kpiHistoryController'
import { createVcpPlanController } from '../controllers/vcpPlanController'
import { createVcpPlannerController } from '../controllers/vcpPlannerController'
import { requireAnyFeature, requireFeature } from '../services/authz/featureGuards'
import { assertOperationalWriteAllowed } from '../services/authz/investorOriginWrite'

/** Investor-home and stakeholder-subtree read-only, for every persisted plan mutation. */
const operationalWrite: RequestHandler = (req, res, next) => {
  if (req.principal == null) {
    next()
    return
  }
  if (!assertOperationalWriteAllowed(req.principal, res)) return
  next()
}

export function createVcpRouter(
  dataSource: DataSource,
  options?: {
    sessionSecret?: string
    measureKpiHistory?: (body: KpiHistoryResponse) => number
    now?: () => Date
  },
): ReturnType<typeof Router> {
  const r = Router()
  const plannerGuard = requireFeature(dataSource, 'vcp.planner')
  const planner = createVcpPlannerController(dataSource)
  r.get('/planner/actuals', plannerGuard, planner.getActuals)
  r.get('/planner/bind-targets', plannerGuard, planner.getBindTargets)

  const plansGuard = requireAnyFeature(dataSource, ['vcp.calculator', 'vcp.planner'])
  const plannerPlansGuard = requireFeature(dataSource, 'vcp.planner')
  const plans = createVcpPlanController(dataSource)
  r.get('/plans', plansGuard, plans.list)
  r.post('/plans/from-breakout', plannerPlansGuard, operationalWrite, plans.fromBreakout)
  r.post('/plans', plansGuard, operationalWrite, plans.create)
  r.get('/plans/:slug', plansGuard, plans.get)
  r.patch('/plans/:slug', plansGuard, operationalWrite, plans.patch)
  r.post('/plans/:slug/status', plansGuard, operationalWrite, plans.setStatus)
  r.delete('/plans/:slug', plansGuard, operationalWrite, plans.remove)
  r.post('/plans/:slug/groups', plansGuard, operationalWrite, plans.createGroup)
  r.patch('/plans/:slug/groups/:groupSlug', plansGuard, operationalWrite, plans.patchGroup)
  r.delete('/plans/:slug/groups/:groupSlug', plansGuard, operationalWrite, plans.deleteGroup)
  r.post('/plans/:slug/units', plansGuard, operationalWrite, plans.createUnit)
  r.patch('/plans/:slug/units/:unitSlug', plansGuard, operationalWrite, plans.patchUnit)
  r.delete('/plans/:slug/units/:unitSlug', plansGuard, operationalWrite, plans.deleteUnit)
  r.post('/plans/:slug/project', plansGuard, plans.project)
  r.post(
    '/plans/:slug/refresh-from-actuals',
    plannerPlansGuard,
    operationalWrite,
    plans.refreshFromActuals,
  )
  r.get('/plans/:slug/revisions', plansGuard, plans.listRevisions)
  r.post('/plans/:slug/revisions', plansGuard, operationalWrite, plans.startRevision)
  r.delete('/plans/:slug/revisions/draft', plansGuard, operationalWrite, plans.discardDraftRevision)
  r.post('/plans/:slug/revisions/publish', plansGuard, operationalWrite, plans.publishRevision)
  r.get('/plans/:slug/revisions/:n', plansGuard, plans.getRevision)

  const historyGuard = requireAnyFeature(dataSource, DEFINITIONS_FEATURE_KEYS)
  const history = createKpiHistoryController(dataSource, {
    sessionSecret: options?.sessionSecret,
    measure: options?.measureKpiHistory,
    now: options?.now,
  })
  r.get('/kpi-history/tree', historyGuard, history.getTree)
  r.get('/kpi-history', historyGuard, history.getHistory)

  return r
}
