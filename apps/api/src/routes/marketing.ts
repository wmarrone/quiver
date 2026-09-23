import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createMarketingSupportListController } from '../controllers/marketingSupportListController'
import type { EncryptedFieldService } from '../services/crypto/EncryptedFieldService'
import { requireFeature } from '../services/authz/featureGuards'
import { requirePhiAccess } from '../services/authz/withinOrg'

export function createMarketingRouter(
  dataSource: DataSource,
  encryptedFields: EncryptedFieldService,
): ReturnType<typeof Router> {
  const r = Router()
  const feature = requireFeature(dataSource, 'marketing.support_lists')
  const phi = requirePhiAccess()
  const c = createMarketingSupportListController(dataSource, encryptedFields)

  r.use(feature, phi)
  r.get('/support-lists', c.list)
  r.post('/support-lists', c.create)
  r.get('/support-lists/columns', c.columns)
  r.post('/support-lists/preview', c.previewDraft)
  r.post('/support-lists/webhook-preview', c.previewWebhook)
  r.get('/support-lists/:slug', c.get)
  r.patch('/support-lists/:slug', c.patch)
  r.post('/support-lists/:slug/duplicate', c.duplicate)
  r.post('/support-lists/:slug/preview', c.previewSaved)
  r.post('/support-lists/:slug/run', c.run)
  r.get('/support-lists/:slug/memberships', c.listMemberships)
  r.post('/support-lists/:slug/memberships/activate', c.bulkActivate)
  r.get('/support-lists/:slug/membership.csv', c.downloadCsv)
  r.post('/support-lists/:slug/memberships/:memberSlug/activate', c.activate)
  r.post('/support-lists/:slug/webhook/send', c.sendWebhook)
  r.get('/support-lists/:slug/deliveries', c.listDeliveries)
  r.get('/support-lists/:slug/downloads', c.listDownloads)
  r.post('/support-lists/:slug/downloads', c.issueDownload)
  r.post('/support-lists/:slug/downloads/:grantSlug/revoke', c.revokeDownload)
  r.get('/support-lists/:slug/runs', c.listRuns)
  return r
}
