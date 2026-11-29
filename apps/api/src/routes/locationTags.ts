import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createLocationTagController } from '../controllers/locationTagController'
import { requireAnyFeature, requireFeature } from '../services/authz/featureGuards'

export function createLocationTagsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createLocationTagController(dataSource)
  const read = requireAnyFeature(dataSource, [
    'operational.facilities.manage',
    'operational.equipment.manage',
    'org-admin.locations.manage',
  ])
  const write = requireFeature(dataSource, 'operational.facilities.manage')
  r.get('/', read, c.list)
  r.post('/', write, c.create)
  r.get('/:slug', read, c.get)
  r.patch('/:slug', write, c.update)
  r.delete('/:slug', write, c.remove)
  return r
}
