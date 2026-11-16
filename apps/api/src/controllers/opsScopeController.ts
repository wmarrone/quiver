import type { RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { listOpsScopePractices } from '../services/iwmsReads/opsScopePractices'
import { sendIwmsRead } from './sendIwmsRead'

export function createOpsScopeController(dataSource: DataSource): {
  listPractices: RequestHandler
} {
  return {
    listPractices: async (req, res) => {
      const p = req.principal
      if (p == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      const result = await listOpsScopePractices(dataSource, p, {})
      await sendIwmsRead(req, res, p, result)
    },
  }
}
