import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createOperatingUnitController } from '../controllers/operatingUnitController'
import {
  requireAnyFeatureOrOperator,
  requireFeatureOrOperator,
} from '../services/authz/featureGuards'

export function createOperatingUnitsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createOperatingUnitController(dataSource)
  const read = requireAnyFeatureOrOperator(dataSource, [
    'operational.facilities.manage',
    'operational.equipment.manage',
    'vcp.planner',
  ])
  const write = requireFeatureOrOperator(dataSource, 'operational.facilities.manage')
  r.get('/', read, c.list)
  r.post('/', write, c.create)
  r.get('/:slug', read, c.get)
  r.patch('/:slug', write, c.update)
  r.put('/:slug/members', write, c.replaceMembers)
  r.delete('/:slug', write, c.remove)
  return r
}
