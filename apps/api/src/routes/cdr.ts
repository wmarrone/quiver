import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createCdrPatientController } from '../controllers/cdrPatientController'
import { requireFeatureOrOperator } from '../services/authz/featureGuards'

export function createCdrRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createCdrPatientController(dataSource)
  r.use(requireFeatureOrOperator(dataSource, 'cdr.clinical-review.read'))
  r.get('/patients', c.list)
  r.get('/patients/:slug', c.get)
  return r
}
