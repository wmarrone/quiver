import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createUserController } from '../controllers/userController'
import { requireFeature } from '../services/authz/featureGuards'

export function createUsersRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createUserController(dataSource)
  r.use(requireFeature(dataSource, 'org-admin.users.manage'))
  r.get('/', c.list)
  r.post('/', c.create)
  r.get('/:slug', c.get)
  r.patch('/:slug', c.update)
  r.delete('/:slug', c.remove)
  return r
}
