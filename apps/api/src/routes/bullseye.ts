import { Router } from 'express'
import type { DataSource } from 'typeorm'
import {
  createBullseyeController,
  type BullseyeDefaultsPort,
} from '../controllers/bullseyeController'
import { requireAnyFeature, requireFeature } from '../services/authz/featureGuards'
import { requirePhiAccess } from '../services/authz/withinOrg'

export function createBullseyeRouter(
  dataSource: DataSource,
  defaults: BullseyeDefaultsPort,
): ReturnType<typeof Router> {
  const r = Router()
  const viewerGuard = requireFeature(dataSource, 'bullseye.viewer')
  const simulatorGuard = requireFeature(dataSource, 'bullseye.simulator')
  const defaultsGuard = requireAnyFeature(dataSource, ['bullseye.viewer', 'bullseye.simulator'])
  const phi = requirePhiAccess()
  const c = createBullseyeController(dataSource, defaults)
  r.get('/defaults', defaultsGuard, c.defaults)
  r.post('/compute', viewerGuard, phi, c.compute)
  r.post('/preview', viewerGuard, phi, c.preview)
  // /simulate uses client-supplied measurements only (no patient DB read).
  r.post('/simulate', simulatorGuard, c.simulate)
  return r
}
