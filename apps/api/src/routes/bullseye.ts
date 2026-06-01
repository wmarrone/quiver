import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createBullseyeController } from '../controllers/bullseyeController'
import { requireFeature } from '../services/authz/featureGuards'

export function createBullseyeRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const viewerGuard = requireFeature(dataSource, 'bullseye.viewer')
  const simulatorGuard = requireFeature(dataSource, 'bullseye.simulator')
  const c = createBullseyeController(dataSource)
  r.post('/compute', viewerGuard, c.compute)
  r.post('/preview', viewerGuard, c.preview)
  r.post('/simulate', simulatorGuard, c.simulate)
  return r
}
