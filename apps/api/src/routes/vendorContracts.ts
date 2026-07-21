import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createVendorContractController } from '../controllers/vendorContractController'
import { requireFeatureOrOperator } from '../services/authz/featureGuards'

export function createVendorContractsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createVendorContractController(dataSource)
  r.use(requireFeatureOrOperator(dataSource, 'operational.facilities.manage'))
  r.get('/', c.list)
  r.post('/', c.create)
  r.get('/:slug', c.get)
  r.patch('/:slug', c.update)
  r.delete('/:slug', c.remove)
  return r
}
