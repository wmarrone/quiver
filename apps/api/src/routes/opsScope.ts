import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createOpsScopeController } from '../controllers/opsScopeController'
import { requireAnyFeatureOrOperator } from '../services/authz/featureGuards'

/**
 * Read-only IWMS scope helpers. Gated by either facilities or equipment manage
 * (same pattern as contacts/vendors).
 */
export function createOpsScopeRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createOpsScopeController(dataSource)
  r.use(
    requireAnyFeatureOrOperator(dataSource, [
      'operational.facilities.manage',
      'operational.equipment.manage',
    ]),
  )
  r.get('/practices', c.listPractices)
  return r
}
