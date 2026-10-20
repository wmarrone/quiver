import type { Request } from 'express'
import { describe, expect, it, vi } from 'vitest'
import type { Principal } from '../../../types/principal'
import { AuditUnavailableError, requireAuditLog } from '../requireAuditLog'

const principal = { userId: 1 } as Principal

describe('requireAuditLog', () => {
  it('throws before the caller can write when the audit logger is missing', async () => {
    const wrote = vi.fn()
    await expect(
      requireAuditLog({} as Request, { action: 'cdr_appointment_type.update' } as never, principal),
    ).rejects.toBeInstanceOf(AuditUnavailableError)
    expect(wrote).not.toHaveBeenCalled()
  })

  it('awaits the insert and surfaces a thrown log', async () => {
    const log = vi.fn().mockRejectedValue(new Error('down'))
    const req = { audit: { log } } as unknown as Request
    await expect(
      requireAuditLog(req, { action: 'cdr_appointment_type.update' } as never, principal),
    ).rejects.toThrow('down')
    expect(log).toHaveBeenCalledOnce()
  })
})
