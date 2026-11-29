import { Router, type Router as ExpressRouter } from 'express'
import { createOperatorDocsController } from '../controllers/operatorDocsController'
import { requireOperator } from '../services/authz/operatorAccess'

export function createOperatorDocsRouter(): ReturnType<typeof ExpressRouter> {
  const r = Router()
  const c = createOperatorDocsController()
  r.use(requireOperator())
  r.get('/', c.list)
  r.get('/search', c.search)
  r.get('/:slug', c.getBySlug)
  return r
}
