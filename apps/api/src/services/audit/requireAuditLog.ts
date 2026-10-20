import type { Request } from 'express'
import type { AuditLogEvent } from './AuditLogWriter'
import type { Principal } from '../../types/principal'

export class AuditUnavailableError extends Error {
  constructor() {
    super('Audit log is unavailable')
    this.name = 'AuditUnavailableError'
  }
}

/** The request has a writer. This does not insert a row. */
export function assertAuditHook(req: Request): void {
  const audit = req.audit
  if (audit == null || typeof audit.log !== 'function') {
    throw new AuditUnavailableError()
  }
}

/**
 * Fail closed. A missing writer, or a thrown insert, must run before the mutation.
 */
export async function requireAuditLog(
  req: Request,
  event: AuditLogEvent,
  principal: Principal,
): Promise<void> {
  assertAuditHook(req)
  const audit = req.audit
  if (audit == null || typeof audit.log !== 'function') {
    throw new AuditUnavailableError()
  }
  await audit.log(event, principal)
}
