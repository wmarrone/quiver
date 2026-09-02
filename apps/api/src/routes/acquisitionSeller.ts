import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createAcquisitionSellerController } from '../controllers/acquisitionSellerController'

export function createAcquisitionSellerRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createAcquisitionSellerController(dataSource)
  r.post('/claim', c.claim)
  r.get('/deal', c.getDeal)
  r.patch('/deal', c.patchDeal)
  r.post('/logout', c.logout)
  return r
}
