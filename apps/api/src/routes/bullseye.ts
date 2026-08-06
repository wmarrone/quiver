import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createBullseyeController } from '../controllers/bullseyeController'
import { requireFeature } from '../services/authz/featureGuards'
import { requirePhiAccess } from '../services/authz/withinOrg'

export function createBullseyeRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const viewerGuard = requireFeature(dataSource, 'bullseye.viewer')
  const simulatorGuard = requireFeature(dataSource, 'bullseye.simulator')
  const phi = requirePhiAccess()
  const c = createBullseyeController(dataSource)
  r.post('/compute', viewerGuard, phi, c.compute)
  r.post('/preview', viewerGuard, phi, c.preview)
  // /simulate uses client-supplied measurements only (no patient DB read).
  r.post('/simulate', simulatorGuard, c.simulate)
  return r
}
