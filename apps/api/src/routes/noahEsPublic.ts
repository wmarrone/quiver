import { Router } from 'express'
import type { Request, RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import {
  createNoahEsPublicRouterHandlers,
  sendNoahEsUniformNotFound,
  writeNoahEsPublicAudit,
} from '../controllers/noahEsController'
import type {
  NoahEsAuditEvent,
  NoahEsConnectionService,
} from '../services/noahEs/noahEsConnectionService'

/**
 * Token-bound public router. Mount at `/noah-es` without session or the guest cookie.
 */
export function createNoahEsPublicRouter(
  service: NoahEsConnectionService,
  dataSource: DataSource,
  writeAudit: (req: Request, event: NoahEsAuditEvent) => Promise<void> = (req, event) =>
    writeNoahEsPublicAudit(dataSource, req, event),
): RequestHandler {
  const r = Router()
  const handlers = createNoahEsPublicRouterHandlers(service, writeAudit)
  r.use((_req, res, next) => {
    res.setHeader('Referrer-Policy', 'no-referrer')
    next()
  })
  r.use((req, _res, next) => {
    const query = req.query
    const code = typeof query.code === 'string' ? query.code : undefined
    const state = typeof query.state === 'string' ? query.state : undefined
    ;(req as Request & { noahEsOidc?: { code?: string; state?: string } }).noahEsOidc = {
      code,
      state,
    }
    if (req.path.includes('/oidc/callback')) {
      req.originalUrl = '/noah-es/oidc/callback'
      req.url = '/oidc/callback'
    } else if (req.path.includes('/approve/')) {
      req.originalUrl = '/noah-es/approve/[redacted]'
    }
    next()
  })
  r.get('/approve/:token', handlers.landing)
  r.post('/approve/:token/continue', handlers.continue)
  r.get('/oidc/callback', handlers.callback)
  r.use((_req, res) => {
    sendNoahEsUniformNotFound(res)
  })
  return r
}
