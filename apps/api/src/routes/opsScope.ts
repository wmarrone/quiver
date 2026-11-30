import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createOpsScopeController } from '../controllers/opsScopeController'
import { requireAnyFeature, requireFeature } from '../services/authz/featureGuards'

/**
 * IWMS / VCP scope helpers. Gated by facilities, equipment, or VCP (from-actuals
 * visibility uses the same practice count as IWMS lists). `/practices` is a read-only
 * helper. `/assignable-master-data` is a read that requires write access to the record
 * owner, so it also requires the facilities feature.
 */
export function createOpsScopeRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createOpsScopeController(dataSource)
  r.use(
    requireAnyFeature(dataSource, [
      'operational.facilities.manage',
      'operational.equipment.manage',
      'vcp.calculator',
      'vcp.planner',
    ]),
  )
  r.get('/practices', c.listPractices)
  r.get(
    '/assignable-master-data',
    requireFeature(dataSource, 'operational.facilities.manage'),
    c.assignableMasterData,
  )
  return r
}
