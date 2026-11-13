import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createConsentController } from '../controllers/consentController'
import { requireAnyFeature, requireFeature } from '../services/authz/featureGuards'
import { requirePhiAccess } from '../services/authz/withinOrg'

export function createConsentDocumentsRouter(dataSource: DataSource): Router {
  const r = Router()
  const c = createConsentController(dataSource)
  r.get('/', requireAnyFeature(dataSource, ['consent.author', 'consent.approve']), c.list)
  r.post('/', requireFeature(dataSource, 'consent.author'), c.create)
  r.get('/:slug', requireAnyFeature(dataSource, ['consent.author', 'consent.approve']), c.get)
  r.put('/:slug', requireFeature(dataSource, 'consent.author'), c.update)
  r.post('/:slug/approvals', requireFeature(dataSource, 'consent.approve'), c.approve)
  r.post('/:slug/publish', requireFeature(dataSource, 'consent.author'), c.publish)
  return r
}

export function createConsentRecordsRouter(dataSource: DataSource): Router {
  const r = Router()
  const c = createConsentController(dataSource)
  r.get(
    '/assignments/:assignmentSlug/items/:itemId/copy',
    requireFeature(dataSource, 'intake.consent'),
    requirePhiAccess(),
    c.copy,
  )
  r.post(
    '/assignments/:assignmentSlug/items/:itemId/withdrawals',
    requireFeature(dataSource, 'consent.withdraw'),
    requirePhiAccess(),
    c.withdraw,
  )
  return r
}
