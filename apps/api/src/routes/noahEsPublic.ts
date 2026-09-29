import { Router } from 'express'
import type { RequestHandler } from 'express'
import { sendNoahEsUniformNotFound } from '../controllers/noahEsController'

/**
 * Mounted at `/noah-es` without a staff session or the guest cookie.
 * This slice does not start a connection here. The operator submits the tenant
 * ID on the practice route. A later approval link can use this mount.
 */
export function createNoahEsPublicRouter(): RequestHandler {
  const r = Router()
  r.use((_req, res) => {
    sendNoahEsUniformNotFound(res)
  })
  return r
}
