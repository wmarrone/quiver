import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createContactController } from '../controllers/contactController'
import { requireAnyFeatureOrOperator } from '../services/authz/featureGuards'

export function createContactsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createContactController(dataSource)
  r.use(
    requireAnyFeatureOrOperator(dataSource, [
      'operational.facilities.manage',
      'operational.equipment.manage',
    ]),
  )
  r.get('/', c.list)
  r.post('/', c.create)
  r.get('/:slug', c.get)
  r.patch('/:slug', c.update)
  r.delete('/:slug', c.remove)
  return r
}
