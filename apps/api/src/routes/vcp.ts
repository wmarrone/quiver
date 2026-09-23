import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createVcpPlanController } from '../controllers/vcpPlanController'
import { createVcpPlannerController } from '../controllers/vcpPlannerController'
import { requireAnyFeature, requireFeature } from '../services/authz/featureGuards'

export function createVcpRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const plannerGuard = requireFeature(dataSource, 'vcp.planner')
  const planner = createVcpPlannerController(dataSource)
  r.get('/planner/actuals', plannerGuard, planner.getActuals)

  const plansGuard = requireAnyFeature(dataSource, ['vcp.calculator', 'vcp.planner'])
  const plannerPlansGuard = requireFeature(dataSource, 'vcp.planner')
  const plans = createVcpPlanController(dataSource)
  r.get('/plans', plansGuard, plans.list)
  r.post('/plans/from-breakout', plannerPlansGuard, plans.fromBreakout)
  r.post('/plans', plansGuard, plans.create)
  r.get('/plans/:slug', plansGuard, plans.get)
  r.patch('/plans/:slug', plansGuard, plans.patch)
  r.post('/plans/:slug/status', plansGuard, plans.setStatus)
  r.delete('/plans/:slug', plansGuard, plans.remove)
  r.post('/plans/:slug/groups', plansGuard, plans.createGroup)
  r.patch('/plans/:slug/groups/:groupSlug', plansGuard, plans.patchGroup)
  r.delete('/plans/:slug/groups/:groupSlug', plansGuard, plans.deleteGroup)
  r.post('/plans/:slug/units', plansGuard, plans.createUnit)
  r.patch('/plans/:slug/units/:unitSlug', plansGuard, plans.patchUnit)
  r.delete('/plans/:slug/units/:unitSlug', plansGuard, plans.deleteUnit)
  r.post('/plans/:slug/project', plansGuard, plans.project)
  r.post('/plans/:slug/refresh-from-actuals', plannerPlansGuard, plans.refreshFromActuals)
  r.get('/plans/:slug/revisions', plansGuard, plans.listRevisions)
  r.post('/plans/:slug/revisions', plansGuard, plans.startRevision)
  r.delete('/plans/:slug/revisions/draft', plansGuard, plans.discardDraftRevision)
  r.post('/plans/:slug/revisions/publish', plansGuard, plans.publishRevision)
  r.get('/plans/:slug/revisions/:n', plansGuard, plans.getRevision)

  return r
}
