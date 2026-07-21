import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createOrgProfileController } from '../controllers/orgProfileController'
import { requireFeatureOrOperator } from '../services/authz/featureGuards'

export function createOrgProfileRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createOrgProfileController(dataSource)
  r.use(requireFeatureOrOperator(dataSource, 'operational.facilities.manage'))
  r.get('/', c.get)
  r.patch('/', c.update)
  r.delete('/', c.remove)
  return r
}
