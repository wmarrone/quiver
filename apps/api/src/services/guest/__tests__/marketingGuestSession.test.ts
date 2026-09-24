import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { Request, Response } from 'express'
import { createGuestPrincipalMiddleware } from '../../../middleware/guestPrincipal'
import {
  marketingGuestFromSession,
  writeMarketingGuestSession,
  type MarketingGuestSessionFields,
} from '../guestSession'

describe('marketing guest session', () => {
  it('keeps verification on the cookie that completed OTP', () => {
    const sessionA: MarketingGuestSessionFields = {}
    const sessionB: MarketingGuestSessionFields = {}
    const grant = { grantId: 9, grantSlug: 'grantslugaaaaaaaaaaaaaa', ownerOrgId: 7 }
    writeMarketingGuestSession(sessionA, { ...grant, verifiedAt: null })
    writeMarketingGuestSession(sessionB, { ...grant, verifiedAt: null })
    writeMarketingGuestSession(sessionB, { ...grant, verifiedAt: new Date() })
    expect(marketingGuestFromSession(sessionA)?.verifiedAt).toBeNull()
    expect(marketingGuestFromSession(sessionB)?.verifiedAt).not.toBeNull()
    expect(sessionA.guestGrantId).toBeUndefined()
    expect(sessionA.workflowAssignmentId).toBeUndefined()
  })

  it('rejects a marketing purpose on visit routes even when visit fields are present', async () => {
    const middleware = createGuestPrincipalMiddleware({} as DataSource)
    const req = {
      method: 'GET',
      session: {
        guestPurpose: 'marketing_support_list',
        marketingGrantId: 9,
        guestGrantId: 9,
        workflowAssignmentId: 3,
        ownerOrgId: 7,
        verifiedAt: new Date().toISOString(),
      },
    } as unknown as Request
    let status = 0
    const res = {
      status(code: number) {
        status = code
        return this
      },
      type() {
        return this
      },
      set() {
        return this
      },
      json(body: unknown) {
        return body
      },
    } as unknown as Response
    const next = vi.fn()
    await middleware(req, res, next)
    expect(status).toBe(401)
    expect(next).not.toHaveBeenCalled()
  })
})
