import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createOpsScopeController } from '../controllers/opsScopeController'
import { requireAnyFeature } from '../services/authz/featureGuards'

/**
 * Read-only IWMS / VCP scope helpers. Gated by facilities, equipment, or VCP
 * (from-actuals visibility uses the same practice count as IWMS lists).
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
  return r
}
