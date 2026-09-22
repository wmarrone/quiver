import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createOperatorBackgroundWorkController } from '../controllers/operatorBackgroundWorkController'
import { requireOperator } from '../services/authz/operatorAccess'

export function createOperatorBackgroundWorkRouter(
  dataSource: DataSource,
): ReturnType<typeof Router> {
  const r = Router()
  const c = createOperatorBackgroundWorkController(dataSource)
  r.use(requireOperator())
  r.get('/', c.list)
  r.get('/locations', c.listLocations)
  r.post('/vcp-precompute', c.enqueueSnapshot)
  r.post('/vcp-recompute-visit-dates', c.enqueueVisitDates)
  return r
}
