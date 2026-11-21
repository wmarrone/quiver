import type { Request } from 'express'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { Org } from '../../../entities/Org'
import { clearRevokedActiveOrg } from '../clearRevokedActiveOrg'

function requestWith(session: {
  activeOrgId?: number
  save?: (cb: (err?: Error) => void) => void
}): Request {
  return { session, audit: { log: vi.fn(async () => undefined) } } as unknown as Request
}

function dataSource(org: { slug: string } | null): DataSource {
  return {
    getRepository(entity: object) {
      if (entity === Org) return { findOne: async () => org }
      throw new Error('unexpected repository')
    },
  } as unknown as DataSource
}

describe('clearRevokedActiveOrg', () => {
  it('clears the hat when the save fails and still writes the audit', async () => {
    const session = {
      activeOrgId: 9,
      save: (cb: (err?: Error) => void) => cb(new Error('store down')),
    }
    const req = requestWith(session)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await clearRevokedActiveOrg(req, dataSource({ slug: 'gone' }), { id: 3, orgId: 1 }, 9)
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('active_org_clear_save_failed'))
    logged.mockRestore()
    expect(session.activeOrgId).toBeUndefined()
    expect(req.audit!.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ACTIVE_ORG_CHANGED',
        details: { fromOrgId: 9, fromOrgSlug: 'gone', reason: 'membership_revoked' },
      }),
    )
  })

  it('saves a cleared hat and omits a blank org slug', async () => {
    const session = {
      activeOrgId: 9,
      save: (cb: (err?: Error) => void) => cb(),
    }
    const req = requestWith(session)
    await clearRevokedActiveOrg(req, dataSource({ slug: '' }), { id: 3, orgId: 1 }, 9)
    expect(session.activeOrgId).toBeUndefined()
    expect(req.audit!.log).toHaveBeenCalledWith(
      expect.objectContaining({
        details: { fromOrgId: 9, reason: 'membership_revoked' },
      }),
    )
  })

  it('logs a non-error save failure and a non-error audit failure', async () => {
    const session = {
      activeOrgId: 9,
      save: (cb: (err?: Error) => void) => cb('store down' as unknown as Error),
    }
    const req = requestWith(session)
    req.audit = {
      log: vi.fn(async () => {
        throw 'audit down'
      }),
    } as never
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await clearRevokedActiveOrg(req, dataSource(null), { id: 3, orgId: 1 }, 9)
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('active_org_clear_save_failed'))
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('active_org_clear_audit_failed'))
    logged.mockRestore()
    expect(session.activeOrgId).toBeUndefined()
  })

  it('still clears the hat when the audit write throws and the org row is gone', async () => {
    const session = { activeOrgId: 9 }
    const req = requestWith(session)
    req.audit = {
      log: vi.fn(async () => {
        throw new Error('audit down')
      }),
    } as never
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(
      clearRevokedActiveOrg(req, dataSource(null), { id: 3, orgId: 1 }, 9),
    ).resolves.toBeUndefined()
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('active_org_clear_audit_failed'))
    logged.mockRestore()
    expect(session.activeOrgId).toBeUndefined()
  })
})
