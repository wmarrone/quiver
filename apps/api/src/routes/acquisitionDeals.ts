import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createAcquisitionDealController } from '../controllers/acquisitionDealController'
import { requireFeature } from '../services/authz/featureGuards'

export function createAcquisitionDealsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createAcquisitionDealController(dataSource)
  r.use(requireFeature(dataSource, 'acquisition.crm', { notFoundWhenDenied: true }))
  r.get('/board', c.listBoard)
  r.post('/', c.create)
  r.get('/:slug', c.get)
  r.patch('/:slug', c.patch)
  r.post('/:slug/advance', c.advance)
  r.post('/:slug/move-back', c.moveBack)
  r.post('/:slug/status', c.setStatus)
  r.post('/:slug/rofrs', c.addRofr)
  r.patch('/:slug/rofrs/:rofrSlug', c.patchRofr)
  r.patch('/:slug/dd-steps/:stepSlug', c.patchDdStep)
  r.post('/:slug/apex-invite', c.invite)
  r.post('/:slug/apex-invite/revoke', c.revoke)
  return r
}
