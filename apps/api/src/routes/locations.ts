import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createLocationController } from '../controllers/locationController'
import { requireAnyFeatureOrOperator } from '../services/authz/featureGuards'

/**
 * Practice-admin Locations (`org-admin.locations.manage`) and portfolio IWMS
 * Locations (`operational.facilities.manage`) share `/api/locations`.
 * Planner reads (`vcp.planner`) can list/get for scope pickers; writes stay on authoring keys.
 */
export function createLocationsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createLocationController(dataSource)
  const read = requireAnyFeatureOrOperator(dataSource, [
    'org-admin.locations.manage',
    'operational.facilities.manage',
    'vcp.planner',
  ])
  const write = requireAnyFeatureOrOperator(dataSource, [
    'org-admin.locations.manage',
    'operational.facilities.manage',
  ])
  r.get('/', read, c.list)
  r.post('/', write, c.create)
  r.post('/import', write, c.importBulk)
  r.get('/:slug', read, c.get)
  r.patch('/:slug', write, c.update)
  r.delete('/:slug', write, c.remove)
  return r
}
