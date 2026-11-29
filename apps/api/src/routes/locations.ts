import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createLocationController } from '../controllers/locationController'
import { requireAnyFeature } from '../services/authz/featureGuards'

/**
 * Practice-admin Locations (`org-admin.locations.manage`) and portfolio IWMS
 * Locations (`operational.facilities.manage`) share `/api/locations`.
 * VCP planner scope pickers use `GET /api/vcp/planner/bind-targets` (`vcp.planner`)
 * so role-based planner access never widens IWMS location reads on regular Networks.
 */
export function createLocationsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createLocationController(dataSource)
  const access = requireAnyFeature(dataSource, [
    'org-admin.locations.manage',
    'operational.facilities.manage',
  ])
  r.get('/', access, c.list)
  r.post('/', access, c.create)
  r.post('/import', access, c.importBulk)
  r.get('/:slug', access, c.get)
  r.patch('/:slug', access, c.update)
  r.delete('/:slug', access, c.remove)
  return r
}
