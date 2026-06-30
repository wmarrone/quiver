import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createWorkflowsController } from '../controllers/workflowsController'
import { requireFeatureOrOperator } from '../services/authz/featureGuards'

export function createWorkflowsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createWorkflowsController(dataSource)
  r.use(requireFeatureOrOperator(dataSource, 'guest-workflow-access'))
  r.get('/definitions', c.listDefinitions)
  r.get('/assignments', c.list)
  r.post('/assignments', c.create)
  r.get('/assignments/:slug', c.get)
  r.patch('/assignments/:slug', c.patch)
  r.post('/assignments/:slug/items', c.addItem)
  r.delete('/assignments/:slug/items/:itemId', c.removeItem)
  r.post('/assignments/:slug/complete', c.complete)
  r.post('/assignments/:slug/grants', c.issueGrant)
  r.post('/assignments/:slug/remind', c.remind)
  r.post('/assignments/:slug/kiosk', c.kiosk)
  r.post('/assignments/:slug/grants/:grantId/revoke', c.revokeGrant)
  r.get('/assignments/:slug/items/:itemId/response', c.getItemResponse)
  return r
}
