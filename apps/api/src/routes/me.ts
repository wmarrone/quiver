import { Router, type Router as ExpressRouter } from 'express'
import type { DataSource } from 'typeorm'
import { createMeController } from '../controllers/meController'

export function createMeRouter(dataSource: DataSource): ReturnType<typeof ExpressRouter> {
  const r = Router()
  const c = createMeController(dataSource)
  r.get('/feature-access', c.featureAccess)
  return r
}
