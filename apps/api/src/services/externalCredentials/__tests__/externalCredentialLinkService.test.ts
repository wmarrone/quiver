import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { VendorContractResponse } from '@quiver/types'
import { PROBLEM_TYPES, problemResult } from '../../../middleware/problemJson'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import {
  CONTRACT_LINK_FORBIDDEN_TITLE,
  credentialTypeAuditValue,
  hydrateLinkedContractStates,
  loadContractSlugById,
  mapCredentialTypeFields,
  resolveCredentialTypeCode,
  validateContractLinkTarget,
} from '../externalCredentialLinkService'

const resolveEffectiveFeaturesMock = vi.fn()
const getVendorContractMock = vi.fn()
const resolveReadableOpsScopeOrgIdsMock = vi.fn()
const loadAppliesToLocationIdsMock = vi.fn()

vi.mock('../../featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => resolveEffectiveFeaturesMock(...args),
  isGrantedInAccess: (access: { granted: Set<string> }, key: string) => access.granted.has(key),
}))

vi.mock('../../iwmsReads/vendorContracts', () => ({
  getVendorContract: (...args: unknown[]) => getVendorContractMock(...args),
  scopeKey: (code: number) => (code === 1 ? 'location' : code === 2 ? 'practice' : 'network'),
}))

vi.mock('../../operational/readableOpsScope', () => ({
  resolveReadableOpsScopeOrgIds: (...args: unknown[]) => resolveReadableOpsScopeOrgIdsMock(...args),
}))

vi.mock('../../authz/nonclinicalHostScope', () => ({
  loadAppliesToLocationIds: (...args: unknown[]) => loadAppliesToLocationIdsMock(...args),
}))

function contractResponse(overrides: Partial<VendorContractResponse> = {}): VendorContractResponse {
  return {
    id: 50,
    slug: 'contractslug50',
    orgId: 10,
    ownerOrgSlug: 'org10',
    ownerName: 'Acme Clinic',
    scope: 'practice',
    locationSlug: null,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    vendorSlug: 'vendor1',
    vendorName: 'Acme Vendor',
    vendorDeactivated: false,
    contactSlug: null,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
    portalUrl: null,
    contractType: 'utilities',
    contractTypeUnknown: null,
    insuranceType: null,
    insuranceTypeUnknown: null,
    description: 'Electric service',
    amountCents: null,
    billingFrequency: null,
    startDate: null,
    endDate: null,
    renewalDate: null,
    autoRenew: false,
    cancellationNoticeDays: null,
    accountNumber: null,
    status: 'active',
    notes: null,
    deactivatedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    documentCount: 0,
    hasPendingDocument: false,
    ...overrides,
  }
}

function makeDataSource(
  opts: {
    findContracts?: unknown[]
    findOneContract?: unknown
  } = {},
): DataSource {
  const find = vi.fn().mockResolvedValue(opts.findContracts ?? [])
  const findOne = vi.fn().mockResolvedValue(opts.findOneContract ?? null)
  return {
    getRepository: vi.fn().mockReturnValue({ find, findOne }),
  } as unknown as DataSource
}

describe('externalCredentialLinkService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resolveEffectiveFeaturesMock.mockResolvedValue({
      granted: new Set(['operational.facilities.manage']),
    })
    resolveReadableOpsScopeOrgIdsMock.mockResolvedValue([10])
    loadAppliesToLocationIdsMock.mockResolvedValue(new Map())
  })

  describe('validateContractLinkTarget', () => {
    const p = testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 })

    it('rejects non-org/non-location host types with 400 before checking features or contracts', async () => {
      const ds = makeDataSource()
      const res = await validateContractLinkTarget(ds, p, {
        credentialOrgId: 10,
        hostType: 'vendor',
        hostLocationSlug: null,
        linkedContractSlug: 'contractslug50',
      })
      expect(res.kind).toBe('problem')
      if (res.kind === 'problem') {
        expect(res.status).toBe(400)
        expect(res.type).toBe(PROBLEM_TYPES.validationFailed)
      }
      expect(getVendorContractMock).not.toHaveBeenCalled()
    })

    it('returns generic 404 when caller lacks operational.facilities.manage', async () => {
      resolveEffectiveFeaturesMock.mockResolvedValue({ granted: new Set() })
      const ds = makeDataSource()
      const res = await validateContractLinkTarget(ds, p, {
        credentialOrgId: 10,
        hostType: 'org',
        hostLocationSlug: null,
        linkedContractSlug: 'contractslug50',
      })
      expect(res).toEqual(problemResult(404, PROBLEM_TYPES.notFound, 'Vendor contract not found'))
      expect(getVendorContractMock).not.toHaveBeenCalled()
    })

    it('propagates generic 404 from getVendorContract verbatim', async () => {
      getVendorContractMock.mockResolvedValue(
        problemResult(404, PROBLEM_TYPES.notFound, 'Vendor contract not found'),
      )
      const ds = makeDataSource()
      const res = await validateContractLinkTarget(ds, p, {
        credentialOrgId: 10,
        hostType: 'org',
        hostLocationSlug: null,
        linkedContractSlug: 'missing99',
      })
      expect(res).toEqual(problemResult(404, PROBLEM_TYPES.notFound, 'Vendor contract not found'))
      expect(getVendorContractMock).toHaveBeenCalledWith(ds, p, {
        slug: 'missing99',
        includeDeactivated: true,
      })
    })

    it('returns byte-identical fixed-title 403 with no detail for cross-org (c), non-covering (e), and deactivated (f)', async () => {
      const ds = makeDataSource()
      const cases = [
        // (c) cross-org contract
        contractResponse({ orgId: 20 }),
        // (e) non-covering location contract for org host
        contractResponse({ scope: 'location', locationSlug: 'loc1' }),
        // (e) network contract
        contractResponse({ scope: 'network' }),
        // (f) deactivated contract
        contractResponse({ deactivatedAt: '2026-06-01T00:00:00.000Z' }),
      ]
      for (const c of cases) {
        getVendorContractMock.mockResolvedValueOnce({ kind: 'ok', body: c })
        const res = await validateContractLinkTarget(ds, p, {
          credentialOrgId: 10,
          hostType: 'org',
          hostLocationSlug: null,
          linkedContractSlug: c.slug,
        })
        expect(res).toEqual({
          kind: 'problem',
          status: 403,
          type: PROBLEM_TYPES.forbidden,
          title: CONTRACT_LINK_FORBIDDEN_TITLE,
        })
      }
    })

    it('allows non-deactivated pending or expired contract (C1: only deactivated refused)', async () => {
      const ds = makeDataSource()
      for (const status of ['pending', 'expired', null] as const) {
        getVendorContractMock.mockResolvedValueOnce({
          kind: 'ok',
          body: contractResponse({ status, deactivatedAt: null }),
        })
        const res = await validateContractLinkTarget(ds, p, {
          credentialOrgId: 10,
          hostType: 'location',
          hostLocationSlug: 'loc1',
          linkedContractSlug: 'contractslug50',
        })
        expect(res).toEqual({ kind: 'ok', contractId: 50, contractSlug: 'contractslug50' })
      }
    })
  })

  describe('hydrateLinkedContractStates (BH201P-4)', () => {
    it('short-circuits with zero queries when no rows have a linked contract', async () => {
      const ds = makeDataSource()
      const p = testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 })
      const out = await hydrateLinkedContractStates(ds, p, [
        { id: 1, orgId: 10, hostType: 1, hostId: 10, linkedVendorContractId: null },
      ])
      expect(out.size).toBe(0)
      expect(ds.getRepository).not.toHaveBeenCalled()
    })

    it('returns full visible state for readable active/inactive/stale contracts', async () => {
      const ds = makeDataSource({
        findContracts: [
          // id 50: same org, practice scope, applies to [101], active
          { id: 50, slug: 'c50', orgId: 10, scope: 2, locationId: null, deactivatedAt: null },
          // id 51: same org, location 102, deactivated
          {
            id: 51,
            slug: 'c51',
            orgId: 10,
            scope: 1,
            locationId: 102,
            deactivatedAt: new Date('2026-05-01T00:00:00.000Z'),
          },
        ],
      })
      loadAppliesToLocationIdsMock.mockResolvedValue(new Map([[50, [101]]]))
      const p = testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 })

      const out = await hydrateLinkedContractStates(ds, p, [
        // location 101 -> covered by c50 (needsRelink false, active true)
        { id: 1, orgId: 10, hostType: 2, hostId: 101, linkedVendorContractId: 50 },
        // location 102 -> NOT covered by c50 (needsRelink true, active true)
        { id: 2, orgId: 10, hostType: 2, hostId: 102, linkedVendorContractId: 50 },
        // location 102 -> covered by c51 (needsRelink false, active false)
        { id: 3, orgId: 10, hostType: 2, hostId: 102, linkedVendorContractId: 51 },
        // missing contract id 999 -> skipped
        { id: 4, orgId: 10, hostType: 1, hostId: 10, linkedVendorContractId: 999 },
      ])

      expect(out.get(1)).toEqual({
        visible: true,
        slug: 'c50',
        active: true,
        needsRelink: false,
      })
      expect(out.get(2)).toEqual({
        visible: true,
        slug: 'c50',
        active: true,
        needsRelink: true,
      })
      expect(out.get(3)).toEqual({
        visible: true,
        slug: 'c51',
        active: false,
        needsRelink: false,
      })
      expect(out.has(4)).toBe(false)
    })

    it('returns { visible: false } with zero contract metadata when unit-scoped caller cannot read the contract', async () => {
      const ds = makeDataSource({
        findContracts: [
          {
            id: 50,
            slug: 'secretcontract',
            orgId: 10,
            scope: 2,
            locationId: null,
            deactivatedAt: null,
          },
        ],
      })
      // Practice contract narrowed to L2 (id 202), while caller is unit-scoped to L1 (id 101)
      loadAppliesToLocationIdsMock.mockResolvedValue(new Map([[50, [202]]]))
      const p = testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        nonclinicalScope: {
          kind: 'units',
          operatingUnitIds: [1],
          operatingUnitSlugs: ['unit1'],
          locationIds: [101],
        },
      })

      const out = await hydrateLinkedContractStates(ds, p, [
        { id: 1, orgId: 10, hostType: 2, hostId: 101, linkedVendorContractId: 50 },
      ])

      const state = out.get(1)
      expect(state).toEqual({ visible: false })
      expect(Object.keys(state ?? {})).toEqual(['visible'])
    })

    it('returns { visible: false } when caller lacks operational.facilities.manage or has nonclinicalScope=none', async () => {
      const ds = makeDataSource({
        findContracts: [
          { id: 50, slug: 'c50', orgId: 10, scope: 2, locationId: null, deactivatedAt: null },
        ],
      })

      // Case 1: equipment-only caller
      resolveEffectiveFeaturesMock.mockResolvedValueOnce({
        granted: new Set(['operational.equipment.manage']),
      })
      const pEquip = testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 })
      const out1 = await hydrateLinkedContractStates(ds, pEquip, [
        { id: 1, orgId: 10, hostType: 1, hostId: 10, linkedVendorContractId: 50 },
      ])
      expect(out1.get(1)).toEqual({ visible: false })

      // Case 2: nonclinicalScope = none
      const pNone = testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        nonclinicalScope: { kind: 'none' },
      })
      const out2 = await hydrateLinkedContractStates(ds, pNone, [
        { id: 1, orgId: 10, hostType: 1, hostId: 10, linkedVendorContractId: 50 },
      ])
      expect(out2.get(1)).toEqual({ visible: false })
    })
  })

  describe('credential type helpers & loadContractSlugById', () => {
    it('maps null, known, and unknown credential type codes', () => {
      expect(mapCredentialTypeFields(null)).toEqual({
        credentialType: null,
        credentialTypeUnknown: null,
      })
      expect(mapCredentialTypeFields(1)).toEqual({
        credentialType: 'vendor_portal',
        credentialTypeUnknown: null,
      })
      expect(mapCredentialTypeFields(99)).toEqual({
        credentialType: null,
        credentialTypeUnknown: 'Unknown (code 99)',
      })
      expect(resolveCredentialTypeCode('other')).toBe(7)
      expect(() => resolveCredentialTypeCode('bogus' as never)).toThrow(/Unknown credential type/)
      expect(credentialTypeAuditValue(null)).toBeNull()
      expect(credentialTypeAuditValue(4)).toBe('utility_account')
      expect(credentialTypeAuditValue(99)).toBe('Unknown (code 99)')
    })

    it('loads contract slug by id or returns null', async () => {
      const ds = makeDataSource({ findOneContract: { id: 50, slug: 'c50' } })
      expect(await loadContractSlugById(ds, null)).toBeNull()
      expect(await loadContractSlugById(ds, 50)).toBe('c50')
      const dsMiss = makeDataSource({ findOneContract: null })
      expect(await loadContractSlugById(dsMiss, 50)).toBeNull()
    })
  })
})
