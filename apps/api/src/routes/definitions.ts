import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { DEFINITIONS_FEATURE_KEYS } from '@quiver/types'
import { createDefinitionsController } from '../controllers/definitionsController'
import { requireAnyFeature } from '../services/authz/featureGuards'

export function createDefinitionsRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const c = createDefinitionsController()
  r.get('/', requireAnyFeature(dataSource, DEFINITIONS_FEATURE_KEYS), c.list)
  return r
}
