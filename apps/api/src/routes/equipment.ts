import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createEquipmentController } from '../controllers/equipmentController'
import { requireFeatureOrOperator } from '../services/authz/featureGuards'

export function createEquipmentRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createEquipmentController(dataSource)
  r.use(requireFeatureOrOperator(dataSource, 'operational.equipment.manage'))
  r.get('/', c.list)
  r.post('/', c.create)
  r.post('/import', c.importBulk)
  r.get('/:slug', c.get)
  r.patch('/:slug', c.update)
  r.delete('/:slug', c.remove)
  return r
}
