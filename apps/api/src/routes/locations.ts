import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createLocationController } from '../controllers/locationController'
import { requireFeature } from '../services/authz/featureGuards'

export function createLocationsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createLocationController(dataSource)
  r.use(requireFeature(dataSource, 'org-admin.locations.manage'))
  r.get('/', c.list)
  r.post('/', c.create)
  r.get('/:slug', c.get)
  r.patch('/:slug', c.update)
  r.delete('/:slug', c.remove)
  return r
}
