import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { createCdrEhrListService } from '../services/cdr/cdrEhrListService'

export function createCdrEhrListController(dataSource: DataSource): {
  list: RequestHandler
} {
  const service = createCdrEhrListService(dataSource)

  return {
    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const response = await service.listForOrg(p.effectiveOrgId)
      res.json(response)
    },
  }
}
