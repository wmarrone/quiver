import type { RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { AuditLogWriter } from '../services/audit/AuditLogWriter'

export type AuditContextTestMode = 'present' | 'missing' | 'throwing'

let testMode: AuditContextTestMode = 'present'

/**
 * Integration tests delete the writer or stub `log` on the real app.
 * A mode other than `present` is refused outside `NODE_ENV=test`.
 */
export function setAuditContextModeForTests(mode: AuditContextTestMode): void {
  if (mode !== 'present' && process.env.NODE_ENV !== 'test') {
    throw new Error('Audit context test mode is only available when NODE_ENV is test.')
  }
  testMode = mode
}

/**
 * Binds `req.audit` for request-scoped, structured audit
 * (see docs/identity-and-auth-architecture.md §4.3, §8).
 * Place after `express.json()` and session / passport.
 */
export function createAuditContextMiddleware(dataSource: DataSource): RequestHandler {
  return (req, _res, next) => {
    if (testMode === 'missing') {
      delete req.audit
      next()
      return
    }
    const writer = new AuditLogWriter(dataSource, () => req)
    if (testMode === 'throwing') {
      writer.log = async () => {
        throw new Error('audit down')
      }
    }
    req.audit = writer
    next()
  }
}
