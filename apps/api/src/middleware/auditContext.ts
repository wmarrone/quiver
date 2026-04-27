import type { RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { AuditLogWriter } from '../services/audit/AuditLogWriter'

/**
 * Binds `req.audit` for request-scoped, structured audit
 * (see docs/identity-and-auth-architecture.md §4.3, §8).
 * Place after `express.json()` and session / passport.
 */
export function createAuditContextMiddleware(dataSource: DataSource): RequestHandler {
  return (req, _res, next) => {
    req.audit = new AuditLogWriter(dataSource, () => req)
    next()
  }
}
