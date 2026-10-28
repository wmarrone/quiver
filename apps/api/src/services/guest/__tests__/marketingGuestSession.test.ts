import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { Request, Response } from 'express'
import { createGuestPrincipalMiddleware } from '../../../middleware/guestPrincipal'
import {
  clearGuestSession,
  guestPrincipalFromSession,
  isGuestVerified,
  marketingGuestFromSession,
  snapshotMarketingGuestGrants,
  writeGuestSession,
  writeMarketingGuestSession,
  type MarketingGuestSessionFields,
} from '../guestSession'

const SLUG_A = 'grantslugaaaaaaaaaaaaaa'
const SLUG_B = 'grantslugbbbbbbbbbbbbbbb'

const CAP_SLUGS = [
  'mktgrant0000000000000001',
  'mktgrant0000000000000002',
  'mktgrant0000000000000003',
  'mktgrant0000000000000004',
  'mktgrant0000000000000005',
  'mktgrant0000000000000006',
  'mktgrant0000000000000007',
  'mktgrant0000000000000008',
  'mktgrant0000000000000009',
  'mktgrant0000000000000010',
  'mktgrant0000000000000011',
  'mktgrant0000000000000012',
  'mktgrant0000000000000013',
  'mktgrant0000000000000014',
  'mktgrant0000000000000015',
  'mktgrant0000000000000016',
  'mktgrant0000000000000017',
] as const

function grant(slug: string, grantId = 9) {
  return { grantId, grantSlug: slug, ownerOrgId: 7, verifiedAt: null as Date | null }
}

describe('marketing guest session', () => {
  it('keeps verification on the cookie that completed OTP', () => {
    const sessionA: MarketingGuestSessionFields = {}
    const sessionB: MarketingGuestSessionFields = {}
    const fields = { grantId: 9, grantSlug: SLUG_A, ownerOrgId: 7 }
    writeMarketingGuestSession(sessionA, { ...fields, verifiedAt: null })
    writeMarketingGuestSession(sessionB, { ...fields, verifiedAt: null })
    writeMarketingGuestSession(sessionB, { ...fields, verifiedAt: new Date() })
    expect(marketingGuestFromSession(sessionA, SLUG_A)?.verifiedAt).toBeNull()
    expect(marketingGuestFromSession(sessionB, SLUG_A)?.verifiedAt).not.toBeNull()
    expect(sessionA.guestGrantId).toBeUndefined()
    expect(sessionA.workflowAssignmentId).toBeUndefined()
  })

  it('keeps independent verification for two slugs and clears both on a workflow write', () => {
    const session: MarketingGuestSessionFields = {}
    writeMarketingGuestSession(session, grant(SLUG_A))
    writeMarketingGuestSession(session, {
      ...grant(SLUG_B, 10),
      ownerOrgId: 8,
      verifiedAt: new Date(),
    })
    expect(marketingGuestFromSession(session, SLUG_A)?.verifiedAt).toBeNull()
    expect(marketingGuestFromSession(session, SLUG_B)?.verifiedAt).not.toBeNull()
    expect(marketingGuestFromSession(session, SLUG_B)?.ownerOrgId).toBe(8)
    writeMarketingGuestSession(session, grant(SLUG_A))
    expect(marketingGuestFromSession(session, SLUG_A)?.verifiedAt).toBeNull()
    expect(marketingGuestFromSession(session, SLUG_B)?.verifiedAt).not.toBeNull()

    const snap = snapshotMarketingGuestGrants(session)
    expect(snap).not.toBe(session.marketingGrants)
    expect(snap?.[SLUG_A]?.grantId).toBe(9)
    if (snap?.[SLUG_A] != null) snap[SLUG_A].grantId = 99
    expect(marketingGuestFromSession(session, SLUG_A)?.grantId).toBe(9)

    writeGuestSession(session, {
      grantId: 1,
      assignmentId: 2,
      ownerOrgId: 7,
      verifiedAt: new Date('2026-03-04T05:06:07.000Z'),
      kiosk: false,
    })
    expect(session.verifiedAt).toBe('2026-03-04T05:06:07.000Z')
    writeGuestSession(session, {
      grantId: 1,
      assignmentId: 2,
      ownerOrgId: 7,
      verifiedAt: null,
      kiosk: false,
    })
    expect(marketingGuestFromSession(session, SLUG_A)).toBeNull()
    expect(marketingGuestFromSession(session, SLUG_B)).toBeNull()
    expect(session.guestPurpose).toBeUndefined()
    expect(session.marketingGrants).toBeUndefined()

    const cleared: MarketingGuestSessionFields = { guestPurpose: 'marketing_support_list' }
    writeMarketingGuestSession(cleared, grant(SLUG_A))
    writeMarketingGuestSession(cleared, grant(SLUG_B, 10))
    clearGuestSession(cleared)
    expect(marketingGuestFromSession(cleared, SLUG_A)).toBeNull()
    expect(marketingGuestFromSession(cleared, SLUG_B)).toBeNull()
    expect(cleared.guestPurpose).toBeUndefined()
  })

  it('rejects a marketing purpose on visit routes even when visit fields are present', async () => {
    const middleware = createGuestPrincipalMiddleware({} as DataSource)
    const req = {
      method: 'GET',
      session: {
        guestPurpose: 'marketing_support_list',
        marketingGrants: {
          [SLUG_A]: {
            grantId: 9,
            grantSlug: SLUG_A,
            ownerOrgId: 7,
            verifiedAt: new Date().toISOString(),
          },
        },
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

  it('drops prototype keys, non-finite verification, and the oldest grant past 16', () => {
    const session: MarketingGuestSessionFields & {
      marketingGrantId?: number
      marketingGrantSlug?: string
    } = {
      marketingGrantId: 4,
      marketingGrantSlug: SLUG_A,
      ownerOrgId: 1,
      verifiedAt: '2020-01-01T00:00:00.000Z',
    }
    writeMarketingGuestSession(session, {
      grantId: 1,
      grantSlug: '__proto__',
      ownerOrgId: 1,
      verifiedAt: new Date(),
    })
    writeMarketingGuestSession(session, {
      grantId: 2,
      grantSlug: 'constructor',
      ownerOrgId: 2,
      verifiedAt: new Date(),
    })
    writeMarketingGuestSession(session, {
      grantId: 3,
      grantSlug: 'prototype',
      ownerOrgId: 3,
      verifiedAt: null,
    })
    expect(marketingGuestFromSession(session, '__proto__')).toBeNull()
    expect(marketingGuestFromSession(session, 'constructor')).toBeNull()
    expect(marketingGuestFromSession(session, 'prototype')).toBeNull()
    expect(session.marketingGrantId).toBeUndefined()
    expect(session.marketingGrantSlug).toBeUndefined()
    expect(session.ownerOrgId).toBeUndefined()
    expect(session.verifiedAt).toBeUndefined()
    expect(({} as { grantId?: number }).grantId).toBeUndefined()

    const poisoned: MarketingGuestSessionFields = {
      guestPurpose: 'marketing_support_list',
      marketingGrants: JSON.parse(
        `{"__proto__":{"grantId":1,"grantSlug":"__proto__","ownerOrgId":1},"constructor":{"grantId":2,"grantSlug":"constructor","ownerOrgId":2},"${SLUG_A}":{"grantId":9,"grantSlug":"${SLUG_A}","ownerOrgId":7,"verifiedAt":"not-a-date"}}`,
      ) as MarketingGuestSessionFields['marketingGrants'],
    }
    expect(marketingGuestFromSession(poisoned, '__proto__')).toBeNull()
    expect(marketingGuestFromSession(poisoned, 'constructor')).toBeNull()
    expect(marketingGuestFromSession(poisoned, SLUG_A)?.verifiedAt).toBeNull()
    expect(marketingGuestFromSession(poisoned, '')).toBeNull()
    expect(snapshotMarketingGuestGrants({ guestPurpose: 'workflow' })).toBeNull()

    const capped: MarketingGuestSessionFields = {}
    for (const slug of CAP_SLUGS) {
      writeMarketingGuestSession(capped, grant(slug))
    }
    expect(Object.keys(capped.marketingGrants ?? {})).toHaveLength(16)
    expect(marketingGuestFromSession(capped, CAP_SLUGS[0])).toBeNull()
    expect(marketingGuestFromSession(capped, CAP_SLUGS[16])?.grantSlug).toBe(CAP_SLUGS[16])

    const refreshed: MarketingGuestSessionFields = {}
    for (const slug of CAP_SLUGS.slice(0, 16)) {
      writeMarketingGuestSession(refreshed, grant(slug))
    }
    writeMarketingGuestSession(refreshed, grant(CAP_SLUGS[0]))
    writeMarketingGuestSession(refreshed, grant(CAP_SLUGS[16]))
    expect(Object.keys(refreshed.marketingGrants ?? {})).toHaveLength(16)
    expect(marketingGuestFromSession(refreshed, CAP_SLUGS[0])?.grantSlug).toBe(CAP_SLUGS[0])
    expect(marketingGuestFromSession(refreshed, CAP_SLUGS[1])).toBeNull()
    expect(marketingGuestFromSession(refreshed, CAP_SLUGS[16])?.grantSlug).toBe(CAP_SLUGS[16])
  })

  it('reads a workflow principal and ignores a marketing map when the purpose is workflow', () => {
    expect(
      isGuestVerified({
        grantId: 1,
        assignmentId: 2,
        ownerOrgId: 7,
        verifiedAt: null,
        kiosk: false,
      }),
    ).toBe(false)
    const verifiedAt = new Date('2026-01-02T03:04:05.000Z')
    expect(
      isGuestVerified({
        grantId: 1,
        assignmentId: 2,
        ownerOrgId: 7,
        verifiedAt,
        kiosk: false,
      }),
    ).toBe(true)
    expect(guestPrincipalFromSession({})).toBeNull()
    expect(
      guestPrincipalFromSession({
        guestGrantId: 4,
        workflowAssignmentId: 5,
        ownerOrgId: 6,
        verifiedAt: verifiedAt.toISOString(),
        kiosk: true,
      }),
    ).toEqual({
      grantId: 4,
      assignmentId: 5,
      ownerOrgId: 6,
      verifiedAt,
      kiosk: true,
    })
    const absent = guestPrincipalFromSession({
      guestGrantId: 4,
      workflowAssignmentId: 5,
      ownerOrgId: 6,
    })
    expect(absent?.verifiedAt).toBeNull()
    expect(absent?.kiosk).toBe(false)

    const workflow: MarketingGuestSessionFields = {
      guestPurpose: 'workflow',
      marketingGrants: {
        [SLUG_A]: {
          grantId: 9,
          grantSlug: SLUG_A,
          ownerOrgId: 7,
          verifiedAt: verifiedAt.toISOString(),
        },
      },
    }
    expect(marketingGuestFromSession(workflow, SLUG_A)).toBeNull()
    const broken: MarketingGuestSessionFields = {
      guestPurpose: 'marketing_support_list',
      marketingGrants: {
        [SLUG_A]: { grantId: 0, grantSlug: SLUG_A, ownerOrgId: 7 },
        other: { grantId: 9, grantSlug: SLUG_A, ownerOrgId: 7 },
        bad: null as unknown as { grantId: number; grantSlug: string; ownerOrgId: number },
        dated: {
          grantId: 9,
          grantSlug: 'dated',
          ownerOrgId: 7,
          verifiedAt: 5 as unknown as string,
        },
      },
    }
    expect(marketingGuestFromSession(broken, SLUG_A)).toBeNull()
    expect(marketingGuestFromSession(broken, 'other')).toBeNull()
    expect(marketingGuestFromSession(broken, 'bad')).toBeNull()
    expect(marketingGuestFromSession(broken, 'dated')).toBeNull()
    const hidden: MarketingGuestSessionFields = { guestPurpose: 'marketing_support_list' }
    const map: Record<string, unknown> = {}
    Object.defineProperty(map, SLUG_A, {
      enumerable: true,
      get: () => ({ grantId: 9, grantSlug: SLUG_A, ownerOrgId: 7 }),
    })
    hidden.marketingGrants = map as MarketingGuestSessionFields['marketingGrants']
    expect(marketingGuestFromSession(hidden, SLUG_A)).toBeNull()
  })
})
