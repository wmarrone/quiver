import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createFeatureAssignmentController } from '../controllers/featureAssignmentController'
import { requireFeature } from '../services/authz/featureGuards'

export function createFeatureAssignmentsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createFeatureAssignmentController(dataSource)
  r.use(requireFeature(dataSource, 'org-admin.users.manage'))
  r.patch('/:slug', c.patch)
  r.post('/:slug/revoke', c.revoke)
  return r
}
