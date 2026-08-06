import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createArrowSpeechIndexController } from '../controllers/arrowSpeechIndexController'
import { requireFeature } from '../services/authz/featureGuards'
import { requirePhiAccess } from '../services/authz/withinOrg'

export function createArrowSpeechIndexRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const viewerGuard = requireFeature(dataSource, 'bullseye.viewer')
  const simulatorGuard = requireFeature(dataSource, 'bullseye.simulator')
  const phi = requirePhiAccess()
  const c = createArrowSpeechIndexController(dataSource)
  r.post('/compute', viewerGuard, phi, c.compute)
  // /simulate uses client-supplied measurements only (no patient DB read).
  r.post('/simulate', simulatorGuard, c.simulate)
  return r
}
