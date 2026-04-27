import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createUserController } from '../controllers/userController'
import { requireAdmin } from '../services/authz/withinOrg'

export function createUsersRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createUserController(dataSource)
  r.use(requireAdmin())
  r.get('/', c.list)
  r.post('/', c.create)
  r.get('/:slug', c.get)
  r.patch('/:slug', c.update)
  r.delete('/:slug', c.remove)
  return r
}
