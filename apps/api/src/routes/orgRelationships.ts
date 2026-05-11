import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createOrgRelationshipController } from '../controllers/orgRelationshipController'
import { requireOperator } from '../services/authz/operatorAccess'

export function createOrgRelationshipsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createOrgRelationshipController(dataSource)
  r.use(requireOperator())
  r.get('/', c.list)
  r.post('/', c.create)
  r.get('/:slug', c.getBySlug)
  r.patch('/:slug', c.patchBySlug)
  r.delete('/:slug', c.remove)
  return r
}
