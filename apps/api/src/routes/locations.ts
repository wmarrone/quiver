import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createLocationController } from '../controllers/locationController'
import { requireAnyFeatureOrOperator } from '../services/authz/featureGuards'

/**
 * Practice-admin Locations (`org-admin.locations.manage`) and portfolio IWMS
 * Locations (`operational.facilities.manage`) share `/api/locations`.
 */
export function createLocationsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createLocationController(dataSource)
  r.use(
    requireAnyFeatureOrOperator(dataSource, [
      'org-admin.locations.manage',
      'operational.facilities.manage',
    ]),
  )
  r.get('/', c.list)
  r.post('/', c.create)
  r.post('/import', c.importBulk)
  r.get('/:slug', c.get)
  r.patch('/:slug', c.update)
  r.delete('/:slug', c.remove)
  return r
}
