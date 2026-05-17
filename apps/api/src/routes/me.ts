import { Router, type Router as ExpressRouter } from 'express'
import type { DataSource } from 'typeorm'
import { createImpersonationController } from '../controllers/impersonationController'
import { createMeController } from '../controllers/meController'

export function createMeRouter(dataSource: DataSource): ReturnType<typeof ExpressRouter> {
  const r = Router()
  const c = createMeController(dataSource)
  const imp = createImpersonationController(dataSource)
  r.get('/', c.me)
  r.get('/orgs', c.listOrgs)
  r.post('/active-org', c.setActiveOrg)
  r.get('/feature-access', c.featureAccess)
  r.get('/impersonate/candidates', imp.listCandidates)
  r.post('/impersonate', imp.start)
  r.delete('/impersonate', imp.stop)
  return r
}
