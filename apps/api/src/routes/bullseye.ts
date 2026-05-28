import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createBullseyeController } from '../controllers/bullseyeController'
import { requireFeatureOrOperator } from '../services/authz/featureGuards'

export function createBullseyeRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const viewerGuard = requireFeatureOrOperator(dataSource, 'bullseye.viewer')
  const simulatorGuard = requireFeatureOrOperator(dataSource, 'bullseye.simulator')
  const c = createBullseyeController(dataSource)
  r.post('/compute', viewerGuard, c.compute)
  r.post('/simulate', simulatorGuard, c.simulate)
  return r
}
