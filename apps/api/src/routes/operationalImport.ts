import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createOperationalImportController } from '../controllers/operationalImportController'
import { requireAnyFeatureOrOperator } from '../services/authz/featureGuards'

/**
 * Downloadable IWMS import assets (Cowork skill zip + TSV templates).
 * Gated by any of the features that can run location or equipment import.
 */
export function createOperationalImportRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createOperationalImportController()
  r.use(
    requireAnyFeatureOrOperator(dataSource, [
      'org-admin.locations.manage',
      'operational.facilities.manage',
      'operational.equipment.manage',
    ]),
  )
  r.get('/cowork-skill', c.downloadCoworkSkill)
  r.get('/template/:entity', c.downloadTemplate)
  return r
}
