import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { VCP_ACTUALS_HORIZONS } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import {
  createVcpPlannerActualsService,
  VcpPlannerLocationNotInScopeError,
} from '../services/vcp/vcpPlannerActualsService'

export function createVcpPlannerController(dataSource: DataSource): {
  getActuals: RequestHandler
} {
  const actualsService = createVcpPlannerActualsService(dataSource)

  return {
    getActuals: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      const rawHorizon = typeof req.query.horizon === 'string' ? req.query.horizon : ''
      if (!VCP_ACTUALS_HORIZONS.includes(rawHorizon as (typeof VCP_ACTUALS_HORIZONS)[number])) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid horizon',
          `horizon must be one of: ${VCP_ACTUALS_HORIZONS.join(', ')}`,
        )
        return
      }

      let locationId: number | undefined
      if (typeof req.query.locationId === 'string' && req.query.locationId.length > 0) {
        const parsed = Number.parseInt(req.query.locationId, 10)
        if (!Number.isFinite(parsed) || parsed < 0) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid locationId',
            'locationId must be a non-negative integer',
          )
          return
        }
        locationId = parsed
      }

      try {
        const result = await actualsService.getActuals(
          p.effectiveOrgId,
          rawHorizon as (typeof VCP_ACTUALS_HORIZONS)[number],
          { locationId },
        )
        res.json(result)
      } catch (err) {
        if (err instanceof VcpPlannerLocationNotInScopeError) {
          sendProblem(
            res,
            404,
            PROBLEM_TYPES.notFound,
            'Location not found',
            'locationId is not part of this practice rollup',
          )
          return
        }
        throw err
      }
    },
  }
}
