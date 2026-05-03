import type { RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import type { FeatureAccessResponse } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { FeatureAccessResolver } from '../services/featureAccess/FeatureAccessResolver'

export function createMeController(dataSource: DataSource): { featureAccess: RequestHandler } {
  return {
    featureAccess: async (req, res) => {
      const p = req.principal
      if (p == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      const resolver = new FeatureAccessResolver(dataSource, p)
      const { apps, features } = await resolver.getAccess()
      const body: FeatureAccessResponse = { apps, features }
      res.json(body)
    },
  }
}
