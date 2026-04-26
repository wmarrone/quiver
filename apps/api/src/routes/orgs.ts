import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createOrgController } from '../controllers/orgController'
import { requirePlatformAdmin } from '../services/authz/withinOrg'

export function createOrgsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createOrgController(dataSource)
  r.use(requirePlatformAdmin)
  r.get('/', c.list)
  r.post('/', c.create)
  r.get('/:slug', c.get)
  r.patch('/:slug', c.update)
  r.delete('/:slug', c.deactivate)
  return r
}
