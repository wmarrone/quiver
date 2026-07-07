import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createArrowSpeechIndexController } from '../controllers/arrowSpeechIndexController'
import { requireFeature } from '../services/authz/featureGuards'

export function createArrowSpeechIndexRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const viewerGuard = requireFeature(dataSource, 'arrow-speech-index.viewer')
  const c = createArrowSpeechIndexController(dataSource)
  r.post('/compute', viewerGuard, c.compute)
  r.post('/preview', viewerGuard, c.preview)
  return r
}
