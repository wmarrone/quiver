import type { Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { problemResult } from '../../../middleware/problemJson'
import type { Principal } from '../../../types/principal'
import { testPrincipal } from '../../../__tests__/testPrincipal'

const readableOpsMock = vi.hoisted(() => vi.fn(async () => [10, 20]))
const masterDataMock = vi.hoisted(() => vi.fn(async () => [10, 30]))
const effectiveWriteMock = vi.hoisted(() =>
  vi.fn(async (): Promise<ReturnType<typeof problemResult> | null> => null),
)
const crossOrgWriteMock = vi.hoisted(() =>
  vi.fn(
    async (
      _ds: DataSource,
      _p: Principal,
      _orgId: number,
    ): Promise<ReturnType<typeof problemResult> | null> => null,
  ),
)

vi.mock('../../operational/readableOpsScope', () => ({
  resolveReadableOpsScopeOrgIds: readableOpsMock,
}))
vi.mock('../../masterData/resolveMasterDataScope', () => ({
  resolveMasterDataScopeOrgIds: masterDataMock,
}))
vi.mock('../../operational/opsScopeWriteTarget', () => ({
  checkEffectiveOrgWriteAccess: effectiveWriteMock,
  checkCrossOrgWriteAccess: crossOrgWriteMock,
}))

import {
  assertVendorOwnerWriteGate,
  checkVendorOwnerWriteGate,
  createCredentialRowAccessEvaluator,
  evaluateVendorRevealGate,
  isVendorCredentialOwner,
  maskCredentialPreview,
  resolveVendorRevealScopeOrgIds,
  resolveVisibleOrgScope,
} from '../externalCredentialAccess'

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

function makePrincipal(overrides: Partial<Principal> = {}): Principal {
  return testPrincipal({
    userId: 100,
    orgId: 10,
    effectiveOrgId: 10,
    isAdmin: true,
    ...overrides,
  })
}

describe('externalCredentialAccess', () => {
  beforeEach(() => {
    readableOpsMock.mockReset().mockResolvedValue([10, 20])
    masterDataMock.mockReset().mockResolvedValue([10, 30])
    effectiveWriteMock.mockReset().mockResolvedValue(null)
    crossOrgWriteMock.mockReset().mockResolvedValue(null)
  })

  describe('Gate 1 — vendor owner write gate', () => {
    it('identifies owning org strictly by effectiveOrgId', () => {
      const p = makePrincipal({ orgId: 1, effectiveOrgId: 10, orgType: PLATFORM_ORG_TYPE_CODE })
      expect(isVendorCredentialOwner(p, 10)).toBe(true)
      expect(isVendorCredentialOwner(p, 1)).toBe(false)
      expect(isVendorCredentialOwner(p, 20)).toBe(false)
    })

    it('allows non-vendor hosts regardless of owning org', () => {
      const p = makePrincipal({ effectiveOrgId: 10 })
      expect(checkVendorOwnerWriteGate(p, 'location', 99, 'update')).toBeNull()
      expect(checkVendorOwnerWriteGate(p, 'equipment', 99, 'rotate')).toBeNull()
    })

    it('returns exact 403 problem messages for all four vendor write actions when non-owner', () => {
      const p = makePrincipal({ effectiveOrgId: 10 })
      const expected: Array<['create' | 'update' | 'rotate' | 'deactivate', string]> = [
        ['create', 'Only the owning organization can create credentials on a shared vendor.'],
        ['update', 'Only the owning organization can update credentials on a shared vendor.'],
        ['rotate', 'Only the owning organization can rotate credentials on a shared vendor.'],
        [
          'deactivate',
          'Only the owning organization can deactivate credentials on a shared vendor.',
        ],
      ]
      for (const [action, detail] of expected) {
        const res = mockRes()
        expect(assertVendorOwnerWriteGate(p, 'vendor', 20, action, res)).toBe(false)
        expect(res.statusCode).toBe(403)
        expect(res.body).toMatchObject({
          type: '/problems/forbidden',
          title: 'Access denied',
          status: 403,
          detail,
        })
      }
    })

    it('assertVendorOwnerWriteGate returns true without writing response for vendor owner', () => {
      const p = makePrincipal({ effectiveOrgId: 10 })
      const res = mockRes()
      expect(assertVendorOwnerWriteGate(p, 'vendor', 10, 'update', res)).toBe(true)
      expect(res.body).toBeNull()
    })
  })

  describe('Gate 2 — vendor reveal gate & scope helpers', () => {
    it('resolveVendorRevealScopeOrgIds calls resolveReadableOpsScopeOrgIds with no featureKeys', async () => {
      const p = makePrincipal({ effectiveOrgId: 10 })
      const scope = await resolveVendorRevealScopeOrgIds(fakeDs, p)
      expect(readableOpsMock).toHaveBeenCalledTimes(1)
      expect(readableOpsMock).toHaveBeenCalledWith(fakeDs, p)
      expect([...scope]).toEqual([10, 20])
    })

    it('resolveVisibleOrgScope unions readable ops and master-data scope and preserves opsOrgIds', async () => {
      const p = makePrincipal({ effectiveOrgId: 10 })
      const result = await resolveVisibleOrgScope(fakeDs, p)
      expect([...result.opsOrgIds]).toEqual([10, 20])
      expect(result.visibleOrgIds).toEqual([10, 20, 30])
    })

    it('evaluates self, downward, and upward vendor reveal decisions', () => {
      const p = makePrincipal({ effectiveOrgId: 10 })
      const scope = new Set([10, 20])

      expect(evaluateVendorRevealGate(p, 10, scope)).toEqual({
        allowed: true,
        direction: 'self',
      })
      expect(evaluateVendorRevealGate(p, 20, scope)).toEqual({
        allowed: true,
        direction: 'down',
      })
      const up = evaluateVendorRevealGate(p, 30, scope)
      expect(up.allowed).toBe(false)
      if (!up.allowed) {
        expect(up.problem).toMatchObject({
          status: 403,
          type: '/problems/forbidden',
          title: 'Access denied',
          detail:
            'Only the owning organization or an organization above it can reveal this credential.',
        })
      }
    })
  })

  describe('maskCredentialPreview', () => {
    it('returns full mask literal when maskPreview is true and stored value when false', () => {
      expect(maskCredentialPreview('ab…yz', true)).toBe('••••')
      expect(maskCredentialPreview('ab…yz', false)).toBe('ab…yz')
    })
  })

  describe('createCredentialRowAccessEvaluator', () => {
    it('computes owner, downward, and upward flags on vendor rows and avoids scope query on owner-only calls', async () => {
      const p = makePrincipal({ effectiveOrgId: 10 })
      const ev = createCredentialRowAccessEvaluator(fakeDs, p)

      const owned = await ev.evaluateRow('vendor', 10, false)
      expect(owned).toEqual({ canReveal: true, canWrite: true, maskPreview: false })
      expect(readableOpsMock).not.toHaveBeenCalled()

      const down = await ev.evaluateRow('vendor', 20, false)
      expect(down).toEqual({ canReveal: true, canWrite: false, maskPreview: false })
      expect(readableOpsMock).toHaveBeenCalledTimes(1)

      const up = await ev.evaluateRow('vendor', 30, false)
      expect(up).toEqual({ canReveal: false, canWrite: false, maskPreview: true })
      // Memoized across calls in the same evaluator.
      expect(readableOpsMock).toHaveBeenCalledTimes(1)
    })

    it('reuses a precomputed revealScope without querying readableOpsScope', async () => {
      const p = makePrincipal({ effectiveOrgId: 10 })
      const ev = createCredentialRowAccessEvaluator(fakeDs, p, new Set([10, 20]))
      expect(await ev.evaluateRow('vendor', 20, false)).toEqual({
        canReveal: true,
        canWrite: false,
        maskPreview: false,
      })
      expect(readableOpsMock).not.toHaveBeenCalled()
    })

    it('sets canReveal and canWrite false on deactivated rows while keeping upward preview masked', async () => {
      const p = makePrincipal({ effectiveOrgId: 10 })
      const ev = createCredentialRowAccessEvaluator(fakeDs, p, new Set([10, 20]))

      expect(await ev.evaluateRow('vendor', 10, true)).toEqual({
        canReveal: false,
        canWrite: false,
        maskPreview: false,
      })
      expect(await ev.evaluateRow('vendor', 30, true)).toEqual({
        canReveal: false,
        canWrite: false,
        maskPreview: true,
      })
      expect(await ev.evaluateRow('location', 10, true)).toEqual({
        canReveal: false,
        canWrite: false,
        maskPreview: false,
      })
    })

    it('honors switched read-level effective write denial on vendor rows without masking owned preview', async () => {
      effectiveWriteMock.mockResolvedValue(
        problemResult(403, '/problems/cross-org-denied', 'Access denied', 'Read-only'),
      )
      const p = makePrincipal({ orgId: 1, effectiveOrgId: 10, isCrossOrg: true })
      const ev = createCredentialRowAccessEvaluator(fakeDs, p, new Set([10, 20]))

      expect(await ev.evaluateRow('vendor', 10, false)).toEqual({
        canReveal: false,
        canWrite: false,
        maskPreview: false,
      })
      expect(effectiveWriteMock).toHaveBeenCalledTimes(1)
    })

    it('honors stakeholderEntry read-only restriction without querying effective write access', async () => {
      const p = makePrincipal({
        orgId: 20,
        effectiveOrgId: 10,
        isCrossOrg: true,
        stakeholderEntry: true,
      })
      const ev = createCredentialRowAccessEvaluator(fakeDs, p, new Set([10]))

      expect(await ev.evaluateRow('vendor', 10, false)).toEqual({
        canReveal: false,
        canWrite: false,
        maskPreview: false,
      })
      expect(effectiveWriteMock).not.toHaveBeenCalled()
    })

    it('evaluates non-vendor rows using effective write and memoized cross-org write checks', async () => {
      crossOrgWriteMock.mockImplementation(async (_ds, _p, orgId: number) =>
        orgId === 20
          ? null
          : problemResult(403, '/problems/cross-org-denied', 'Access denied', 'Read-only'),
      )
      const p = makePrincipal({ effectiveOrgId: 10 })
      const ev = createCredentialRowAccessEvaluator(fakeDs, p)

      expect(await ev.evaluateRow('location', 10, false)).toEqual({
        canReveal: true,
        canWrite: true,
        maskPreview: false,
      })
      expect(await ev.evaluateRow('location', 20, false)).toEqual({
        canReveal: true,
        canWrite: true,
        maskPreview: false,
      })
      expect(await ev.evaluateRow('equipment', 20, false)).toEqual({
        canReveal: true,
        canWrite: true,
        maskPreview: false,
      })
      expect(await ev.evaluateRow('location', 30, false)).toEqual({
        canReveal: false,
        canWrite: false,
        maskPreview: false,
      })
      // orgId 20 cached across two non-vendor rows; orgId 30 queried once.
      expect(crossOrgWriteMock).toHaveBeenCalledTimes(2)
    })
  })
})
