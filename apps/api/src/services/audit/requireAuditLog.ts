import type { Request } from 'express'
import type { AuditLogEvent, AuditLogWriter } from './AuditLogWriter'
import type { Principal } from '../../types/principal'

export class AuditUnavailableError extends Error {
  constructor() {
    super('Audit log is unavailable')
    this.name = 'AuditUnavailableError'
  }
}

function requireAuditWriter(req: Request): AuditLogWriter {
  const audit = req.audit
  if (audit == null || typeof audit.log !== 'function') {
    throw new AuditUnavailableError()
  }
  return audit
}

/** The request has a writer. This does not insert a row. */
export function assertAuditHook(req: Request): void {
  requireAuditWriter(req)
}

/**
 * Fail closed. A missing writer, or a thrown insert, must run before the mutation.
 */
export async function requireAuditLog(
  req: Request,
  event: AuditLogEvent,
  principal: Principal,
): Promise<void> {
  const audit = requireAuditWriter(req)
  try {
    await audit.log(event, principal)
  } catch (err) {
    if (err instanceof AuditUnavailableError) throw err
    throw new AuditUnavailableError()
  }
}
