import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createConsentController } from '../controllers/consentController'
import { requireFeature } from '../services/authz/featureGuards'
import { requireAdmin, requirePhiAccess } from '../services/authz/withinOrg'

export function createConsentDocumentsRouter(dataSource: DataSource): Router {
  const r = Router()
  const c = createConsentController(dataSource)
  r.get('/', requireAdmin(), c.list)
  r.post('/', requireAdmin(), c.create)
  r.get('/:slug', requireAdmin(), c.get)
  r.put('/:slug', requireAdmin(), c.update)
  r.post('/:slug/publish', requireAdmin(), c.publish)
  return r
}

export function createConsentRecordsRouter(dataSource: DataSource): Router {
  const r = Router()
  const c = createConsentController(dataSource)
  r.get(
    '/assignments/:assignmentSlug/items/:itemId/copy',
    requireFeature(dataSource, 'guest-workflow-access'),
    requirePhiAccess(),
    c.copy,
  )
  r.post(
    '/assignments/:assignmentSlug/items/:itemId/withdrawals',
    requireFeature(dataSource, 'guest-workflow-access'),
    requirePhiAccess(),
    c.withdraw,
  )
  return r
}
