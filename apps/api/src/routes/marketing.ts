import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createMarketingSupportListController } from '../controllers/marketingSupportListController'
import { requireFeature } from '../services/authz/featureGuards'
import { requirePhiAccess } from '../services/authz/withinOrg'

export function createMarketingRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const feature = requireFeature(dataSource, 'marketing.support_lists')
  const phi = requirePhiAccess()
  const c = createMarketingSupportListController(dataSource)

  r.use(feature, phi)
  r.get('/support-lists', c.list)
  r.post('/support-lists', c.create)
  r.get('/support-lists/columns', c.columns)
  r.post('/support-lists/preview', c.previewDraft)
  r.get('/support-lists/:slug', c.get)
  r.patch('/support-lists/:slug', c.patch)
  r.post('/support-lists/:slug/preview', c.previewSaved)
  r.post('/support-lists/:slug/run', c.run)
  r.get('/support-lists/:slug/memberships', c.listMemberships)
  r.get('/support-lists/:slug/membership.csv', c.downloadCsv)
  r.post('/support-lists/:slug/memberships/:memberSlug/activate', c.activate)
  r.get('/support-lists/:slug/runs', c.listRuns)
  return r
}
