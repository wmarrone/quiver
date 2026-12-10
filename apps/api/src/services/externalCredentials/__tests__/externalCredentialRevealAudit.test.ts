import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExternalCredential } from '../../../entities/ExternalCredential'
import { testPrincipal } from '../../../__tests__/testPrincipal'

const readableOpsMock = vi.hoisted(() => vi.fn(async () => [10, 20]))

vi.mock('../../operational/readableOpsScope', () => ({
  resolveReadableOpsScopeOrgIds: readableOpsMock,
}))

import {
  assertRevealAuditAvailable,
  authorizeVendorOrHostReveal,
  recordRevealAllowedFailClosed,
} from '../externalCredentialRevealAudit'

const fakeDs = {} as DataSource

function mockRes() {
  const res = {
    statusCode: 200,
    body: null as unknown,
    status(code: number) {
      this.statusCode = code
      return this
    },
    type() {
      return this
    },
    json(payload: unknown) {
      this.body = payload
      return this
    },
  }
  return res as unknown as Response & { statusCode: number; body: unknown }
}

function makeRow(overrides: Partial<ExternalCredential> = {}): ExternalCredential {
  return {
    id: 42,
    slug: 'credslug123456789012345',
    orgId: 30,
    hostType: 6,
    hostId: 77,
    label: 'Sensitive Label Text',
    portalUrl: null,
    username: 'secret-user',
    passwordCiphertext: 'enc:v1:stub',
    passwordPreview: 'ab…yz',
    passwordRotatedAt: new Date('2026-01-01T00:00:00.000Z'),
    notes: 'Private notes',
    deactivatedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  } as ExternalCredential
}

describe('externalCredentialRevealAudit', () => {
  beforeEach(() => {
    readableOpsMock.mockReset().mockResolvedValue([10, 20])
  })

  describe('authorizeVendorOrHostReveal', () => {
    it('returns self or down for non-vendor hosts without consulting vendor reveal scope', async () => {
      const p = testPrincipal({ userId: 5, orgId: 10, effectiveOrgId: 10 })
      const req = { audit: { log: vi.fn() } } as unknown as Request
      const res = mockRes()

      expect(
        await authorizeVendorOrHostReveal(fakeDs, req, res, p, makeRow({ orgId: 10 }), 'location'),
      ).toBe('self')
      expect(
        await authorizeVendorOrHostReveal(fakeDs, req, res, p, makeRow({ orgId: 20 }), 'location'),
      ).toBe('down')
      expect(readableOpsMock).not.toHaveBeenCalled()
    })

    it('returns self or down for allowed vendor reveals without writing a denied audit row', async () => {
      const p = testPrincipal({ userId: 5, orgId: 10, effectiveOrgId: 10 })
      const log = vi.fn()
      const req = { audit: { log } } as unknown as Request
      const res = mockRes()

      expect(
        await authorizeVendorOrHostReveal(fakeDs, req, res, p, makeRow({ orgId: 10 }), 'vendor'),
      ).toBe('self')
      expect(
        await authorizeVendorOrHostReveal(fakeDs, req, res, p, makeRow({ orgId: 20 }), 'vendor'),
      ).toBe('down')
      expect(log).not.toHaveBeenCalled()
    })

    it('writes EXTERNAL_CREDENTIAL_REVEAL_DENIED fail-closed and sends 403 on upward vendor reveal', async () => {
      const p = testPrincipal({ userId: 5, orgId: 10, effectiveOrgId: 10 })
      const log = vi.fn().mockResolvedValue(undefined)
      const req = { audit: { log } } as unknown as Request
      const res = mockRes()
      const row = makeRow({ orgId: 30 })

      const direction = await authorizeVendorOrHostReveal(fakeDs, req, res, p, row, 'vendor')
      expect(direction).toBeNull()
      expect(res.statusCode).toBe(403)
      expect(res.body).toMatchObject({
        type: '/problems/forbidden',
        status: 403,
        detail:
          'Only the owning organization or an organization above it can reveal this credential.',
      })
      expect(log).toHaveBeenCalledTimes(1)
      expect(log).toHaveBeenCalledWith(
        {
          action: 'EXTERNAL_CREDENTIAL_REVEAL_DENIED',
          resourceType: 'external_credential',
          resourceId: 42,
          details: {
            slug: 'credslug123456789012345',
            hostType: 'vendor',
            hostId: 77,
            owningOrgId: 30,
            reason: 'owning_org',
          },
        },
        p,
      )
      const serialized = JSON.stringify(log.mock.calls[0]?.[0])
      expect(serialized).not.toContain('Sensitive Label Text')
      expect(serialized).not.toContain('secret-user')
      expect(serialized).not.toContain('ab…yz')
    })

    it('fails closed with 500 when denied audit hook is missing or throws', async () => {
      const p = testPrincipal({ userId: 5, orgId: 10, effectiveOrgId: 10 })
      const row = makeRow({ orgId: 30 })

      const resMissing = mockRes()
      expect(
        await authorizeVendorOrHostReveal(fakeDs, {} as Request, resMissing, p, row, 'vendor'),
      ).toBeNull()
      expect(resMissing.statusCode).toBe(500)

      const resThrowing = mockRes()
      const reqThrowing = {
        audit: { log: vi.fn().mockRejectedValue(new Error('db down')) },
      } as unknown as Request
      expect(
        await authorizeVendorOrHostReveal(fakeDs, reqThrowing, resThrowing, p, row, 'vendor'),
      ).toBeNull()
      expect(resThrowing.statusCode).toBe(500)
    })
  })

  describe('assertRevealAuditAvailable', () => {
    it('returns true when audit writer is present and sends 500 when missing', () => {
      const okRes = mockRes()
      expect(
        assertRevealAuditAvailable({ audit: { log: vi.fn() } } as unknown as Request, okRes),
      ).toBe(true)
      expect(okRes.body).toBeNull()

      const failRes = mockRes()
      expect(assertRevealAuditAvailable({} as Request, failRes)).toBe(false)
      expect(failRes.statusCode).toBe(500)
    })
  })

  describe('recordRevealAllowedFailClosed', () => {
    it('writes EXTERNAL_CREDENTIAL_REVEALED with IDs/slugs/keys/enums only and no label', async () => {
      const p = testPrincipal({ userId: 5, orgId: 10, effectiveOrgId: 10 })
      const log = vi.fn().mockResolvedValue(undefined)
      const req = { audit: { log } } as unknown as Request
      const res = mockRes()

      const ok = await recordRevealAllowedFailClosed(
        req,
        res,
        p,
        makeRow({ orgId: 20 }),
        'vendor',
        'vendorslug123456789012',
        'down',
      )
      expect(ok).toBe(true)
      expect(log).toHaveBeenCalledWith(
        {
          action: 'EXTERNAL_CREDENTIAL_REVEALED',
          resourceType: 'external_credential',
          resourceId: 42,
          details: {
            slug: 'credslug123456789012345',
            hostType: 'vendor',
            hostId: 77,
            hostSlug: 'vendorslug123456789012',
            owningOrgId: 20,
            direction: 'down',
          },
        },
        p,
      )
      expect(JSON.stringify(log.mock.calls[0]?.[0])).not.toContain('Sensitive Label Text')
    })

    it('returns false and sends 500 when audit write throws or writer is missing', async () => {
      const p = testPrincipal({ userId: 5, orgId: 10, effectiveOrgId: 10 })
      const resMissing = mockRes()
      expect(
        await recordRevealAllowedFailClosed(
          {} as Request,
          resMissing,
          p,
          makeRow({ orgId: 10 }),
          'vendor',
          'vendorslug123456789012',
          'self',
        ),
      ).toBe(false)
      expect(resMissing.statusCode).toBe(500)

      const resThrowing = mockRes()
      const reqThrowing = {
        audit: { log: vi.fn().mockRejectedValue(new Error('audit down')) },
      } as unknown as Request
      expect(
        await recordRevealAllowedFailClosed(
          reqThrowing,
          resThrowing,
          p,
          makeRow({ orgId: 10 }),
          'vendor',
          'vendorslug123456789012',
          'self',
        ),
      ).toBe(false)
      expect(resThrowing.statusCode).toBe(500)
    })
  })
})
