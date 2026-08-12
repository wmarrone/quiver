import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createLocationTagController } from '../controllers/locationTagController'
import {
  requireAnyFeatureOrOperator,
  requireFeatureOrOperator,
} from '../services/authz/featureGuards'

export function createLocationTagsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createLocationTagController(dataSource)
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
  r.delete('/:slug', write, c.remove)
  return r
}
