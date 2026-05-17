import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { orgNetworkQuerySchema } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseQuery } from '../util/zodBody'
import { requireSlugParam } from '../util/resourceSlug'
import { createOrgNetworkService } from '../services/orgNetwork/orgNetworkService'

export function createOrgNetworkController(dataSource: DataSource): {
  getWholeNetwork: RequestHandler
  getOrgNetwork: RequestHandler
} {
  const service = createOrgNetworkService(dataSource)

  function parseNetworkQuery(req: Request, res: Response) {
    const parsed = parseQuery(req.query, orgNetworkQuerySchema)
    if (!parsed.ok) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsed.message)
      return null
    }
    return parsed.value
  }

  return {
    getWholeNetwork: async (req: Request, res: Response) => {
      const query = parseNetworkQuery(req, res)
      if (query == null) {
        return
      }
      const body = await service.getWholeNetwork(query)
      res.json(body)
    },

    getOrgNetwork: async (req: Request, res: Response) => {
      const slug = requireSlugParam(req, res, 'slug')
      if (slug == null) {
        return
      }
      const query = parseNetworkQuery(req, res)
      if (query == null) {
        return
      }
      const body = await service.getSubgraph(slug, query)
      if (body == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      res.json(body)
    },
  }
}
