import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createUserController } from '../controllers/userController'
import { requireAdmin } from '../services/authz/withinOrg'

export function createUsersRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createUserController(dataSource)
  r.use(requireAdmin)
  r.get('/', c.list)
  r.post('/', c.create)
  r.get('/:id', c.get)
  r.patch('/:id', c.update)
  r.delete('/:id', c.remove)
  return r
}
