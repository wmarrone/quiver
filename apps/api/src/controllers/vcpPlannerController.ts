import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { VCP_ACTUALS_HORIZONS } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { createVcpPlannerActualsService } from '../services/vcp/vcpPlannerActualsService'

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

      const result = await actualsService.getActuals(
        p.effectiveOrgId,
        rawHorizon as (typeof VCP_ACTUALS_HORIZONS)[number],
      )
      res.json(result)
    },
  }
}
