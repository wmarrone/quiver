import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createVcpPlannerController } from '../controllers/vcpPlannerController'
import { requireFeature } from '../services/authz/featureGuards'

export function createVcpRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const guard = requireFeature(dataSource, 'vcp.planner')
  const c = createVcpPlannerController(dataSource)
  r.get('/planner/actuals', guard, c.getActuals)
  return r
}
