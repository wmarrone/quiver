import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createArchimedesController } from '../controllers/archimedesController'
import { requireAnyFeature, requireFeature } from '../services/authz/featureGuards'

export function createArchimedesRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createArchimedesController(dataSource)

  r.get('/meta', requireAnyFeature(dataSource, ['vcp.calculator', 'vcp.planner']), c.meta)
  r.post('/simulate', requireAnyFeature(dataSource, ['vcp.calculator', 'vcp.planner']), c.simulate)
  r.get('/planner/hydrate', requireFeature(dataSource, 'vcp.planner'), c.plannerHydrate)
  r.get('/planner/breakout', requireFeature(dataSource, 'vcp.planner'), c.plannerBreakout)
  r.post('/planner/simulate', requireFeature(dataSource, 'vcp.planner'), c.plannerSimulate)

  return r
}
