import type { Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { createExternalCredentialController } from '../../controllers/externalCredentialController'
import { Equipment } from '../../entities/Equipment'
import { ExternalCredential } from '../../entities/ExternalCredential'
import { ExternalCredentialRotation } from '../../entities/ExternalCredentialRotation'
import { Location } from '../../entities/Location'
import { OpsLicense } from '../../entities/OpsLicense'
import { Org } from '../../entities/Org'
import { Vendor } from '../../entities/Vendor'
import { VendorContract } from '../../entities/VendorContract'
import { VendorContractLocation } from '../../entities/VendorContractLocation'
import type { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import { createCredentialRowAccessEvaluator } from '../../services/externalCredentials/externalCredentialAccess'
import {
  hostTypeKey,
  resolveHost,
  resolveHostById,
} from '../../services/externalCredentials/externalCredentialHostResolver'
import type { Principal } from '../../types/principal'

vi.mock('../../services/featureAccess/FeatureAccessResolver', () => ({
  FeatureAccessResolver: vi.fn().mockImplementation(() => ({
    isFeatureEnabled: vi.fn().mockResolvedValue(true),
    isRoleEligible: vi.fn().mockResolvedValue(true),
    evaluateNetworkAssignment: vi.fn().mockResolvedValue({ granted: true }),
    evaluatePersonAssignment: vi.fn().mockResolvedValue({ granted: true }),
    evaluateFeatureGrant: vi.fn().mockResolvedValue({ granted: true }),
  })),
}))

const effectiveWrite = vi.hoisted(() =>
  vi.fn(async (_ds: unknown, _p: unknown, _res: unknown) => true),
)
const crossOrgWrite = vi.hoisted(() =>
  vi.fn(async (_ds: unknown, _p: unknown, _orgId: unknown, _res: unknown) => true),
)
const checkEffectiveWrite = vi.hoisted(() => vi.fn(async () => null))
const checkCrossOrgWrite = vi.hoisted(() => vi.fn(async () => null))
const validateLinkMock = vi.hoisted(() => vi.fn())
const hydrateLinksMock = vi.hoisted(() => vi.fn())
const loadContractSlugMock = vi.hoisted(() => vi.fn())

vi.mock('../../services/operational/readableOpsScope', () => ({
  resolveReadableOpsScopeOrgIds: vi.fn(async () => [5]),
}))

vi.mock('../../services/masterData/resolveMasterDataScope', () => ({
  resolveMasterDataScopeOrgIds: vi.fn(async () => [5]),
}))

vi.mock('../../services/operational/opsScopeWriteTarget', () => ({
  assertEffectiveOrgWriteAccess: (ds: unknown, p: unknown, res: unknown) =>
    effectiveWrite(ds, p, res),
  assertCrossOrgWriteAccess: (ds: unknown, p: unknown, orgId: unknown, res: unknown) =>
    crossOrgWrite(ds, p, orgId, res),
  checkEffectiveOrgWriteAccess: () => checkEffectiveWrite(),
  checkCrossOrgWriteAccess: () => checkCrossOrgWrite(),
}))

vi.mock(
  '../../services/externalCredentials/externalCredentialLinkService',
  async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>()
    return {
      ...actual,
      validateContractLinkTarget: (...args: unknown[]) => validateLinkMock(...args),
      hydrateLinkedContractStates: (...args: unknown[]) => hydrateLinksMock(...args),
      loadContractSlugById: (...args: unknown[]) => loadContractSlugMock(...args),
    }
  },
)

function mockRes() {
  const res = {
    statusCode: 200,
    body: null as unknown,
    headers: {} as Record<string, string>,
    status(code: number) {
      this.statusCode = code
      return this
    },
    json(payload: unknown) {
      this.body = payload
      return this
    },
    type() {
      return this
    },
    send() {
      return this
    },
    end() {
      return this
    },
    setHeader(name: string, value: string) {
      this.headers[name] = value
      return this
    },
  }
  return res as unknown as Response & { statusCode: number; body: unknown }
}

function principal(overrides: Partial<Principal> = {}): Principal {
  return {
    userId: 10,
    orgId: 5,
    orgSlug: 'practiceorgslug1234567',
    isAdmin: true,
    isProvider: false,
    roleKeys: ['org_admin'],
    orgType: PLATFORM_ORG_TYPE_CODE,
    orgIsPracticeGroup: false,
    effectiveOrgId: 5,
    effectiveOrgSlug: 'practiceorgslug1234567',
    effectiveOrgType: 2,
    isCrossOrg: false,
    canAccessPhi: false,
    homeUserId: 10,
    homeOrgId: 5,
    homeOrgSlug: 'practiceorgslug1234567',
    homeOrgType: PLATFORM_ORG_TYPE_CODE,
    homeOrgIsPracticeGroup: false,
    homeIsAdmin: true,
    homeIsProvider: false,
    homeRoleKeys: ['org_admin'],
    actingAsUserId: null,
    nonclinicalScope: { kind: 'unrestricted' },
    ...overrides,
  }
}

describe('externalCredentialController QVR-201 fold-ins & host resolver', () => {
  let credRepo: {
    findOne: ReturnType<typeof vi.fn>
    find: ReturnType<typeof vi.fn>
    create: ReturnType<typeof vi.fn>
    save: ReturnType<typeof vi.fn>
  }
  let rotationRepo: {
    find: ReturnType<typeof vi.fn>
    create: ReturnType<typeof vi.fn>
    save: ReturnType<typeof vi.fn>
  }
  let locationRepo: { findOne: ReturnType<typeof vi.fn> }
  let contractRepo: { findOne: ReturnType<typeof vi.fn> }
  let orgRepo: { findOne: ReturnType<typeof vi.fn> }
  let equipmentRepo: { findOne: ReturnType<typeof vi.fn> }
  let licenseRepo: { findOne: ReturnType<typeof vi.fn> }
  let vendorRepo: { findOne: ReturnType<typeof vi.fn> }
  let encryptedFields: { encrypt: ReturnType<typeof vi.fn>; decrypt: ReturnType<typeof vi.fn> }
  let dataSource: { getRepository: ReturnType<typeof vi.fn> }

  const locationCode = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get('location')!.code

  function makeCredRow(overrides: Record<string, unknown> = {}) {
    return {
      id: 42,
      slug: 'credslug123456789012345',
      orgId: 5,
      hostType: locationCode,
      hostId: 30,
      credentialType: 4,
      linkedVendorContractId: 500,
      label: 'Electric Portal',
      portalUrl: null,
      username: 'ops@clinic.test',
      passwordCiphertext: 'v1:ct',
      passwordPreview: 'pa…12',
      passwordRotatedAt: new Date('2026-01-01T00:00:00.000Z'),
      notes: null,
      deactivatedAt: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      ...overrides,
    }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    effectiveWrite.mockResolvedValue(true)
    crossOrgWrite.mockResolvedValue(true)
    checkEffectiveWrite.mockResolvedValue(null)
    checkCrossOrgWrite.mockResolvedValue(null)
    validateLinkMock.mockResolvedValue({
      kind: 'ok',
      contractId: 500,
      contractSlug: 'contractslug1234567890',
    })
    hydrateLinksMock.mockResolvedValue(new Map())
    loadContractSlugMock.mockResolvedValue(null)

    credRepo = {
      findOne: vi.fn(),
      find: vi.fn().mockResolvedValue([]),
      create: vi.fn((x) => x),
      save: vi.fn(async (x) => ({
        id: 99,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        deactivatedAt: null,
        ...x,
      })),
    }
    rotationRepo = {
      find: vi.fn().mockResolvedValue([]),
      create: vi.fn((x) => x),
      save: vi.fn(async (x) => x),
    }
    locationRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 30,
        slug: 'locationslug1234567890',
        name: 'North Clinic',
        orgId: 5,
        deactivatedAt: null,
      }),
    }
    contractRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 500,
        slug: 'contractslug1234567890',
        description: 'Utility Plan',
        orgId: 5,
        deactivatedAt: null,
      }),
    }
    orgRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 5,
        slug: 'practiceorgslug1234567',
        name: 'Acme Practice',
        deactivatedAt: null,
      }),
    }
    equipmentRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 60,
        slug: 'equipslug1234567890123',
        make: 'Otometrics',
        model: 'Madsen',
        orgId: 5,
        deactivatedAt: null,
      }),
    }
    licenseRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 70,
        slug: 'licslug123456789012345',
        issuingAuthority: 'State Board',
        licenseNumber: 'AUD-123',
        orgId: 5,
        deactivatedAt: null,
      }),
    }
    vendorRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 80,
        slug: 'vendorslug123456789012',
        name: 'Power Co',
        orgId: 5,
        deactivatedAt: null,
      }),
    }
    encryptedFields = {
      encrypt: vi.fn().mockResolvedValue('v1:new-ct'),
      decrypt: vi.fn().mockResolvedValue('secret1234'),
    }
    dataSource = {
      getRepository: vi.fn((entity: unknown) => {
        if (entity === ExternalCredential) return credRepo
        if (entity === ExternalCredentialRotation) return rotationRepo
        if (entity === Location) return locationRepo
        if (entity === VendorContract) return contractRepo
        if (entity === Org) return orgRepo
        if (entity === Equipment) return equipmentRepo
        if (entity === OpsLicense) return licenseRepo
        if (entity === Vendor) return vendorRepo
        if (entity === VendorContractLocation) return { find: vi.fn().mockResolvedValue([]) }
        throw new Error(`Unexpected repo ${String(entity)}`)
      }),
    }
  })

  function controller() {
    return createExternalCredentialController({
      dataSource: dataSource as never,
      encryptedFields: encryptedFields as unknown as EncryptedFieldService,
    })
  }

  it('Bob 4: ignores unknown query keys on GET /api/external-credentials', async () => {
    const row = makeCredRow({ linkedVendorContractId: null })
    credRepo.find.mockResolvedValue([row])
    const res = mockRes()
    await controller().list(
      {
        principal: principal(),
        query: { credentialType: 'utility_account', unexpectedExtraKey: 'ignored-value' },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(200)
    expect((res.body as unknown[]).length).toBe(1)
  })

  it('BH201P-2: listByLinkedContract uses QVR-203 row access evaluator and matches host branch', async () => {
    const row = makeCredRow()
    credRepo.find.mockResolvedValue([row])
    hydrateLinksMock.mockResolvedValue(
      new Map([
        [
          row.id,
          { visible: true, slug: 'contractslug1234567890', active: true, needsRelink: false },
        ],
      ]),
    )
    const p = principal()
    const expected = await createCredentialRowAccessEvaluator(dataSource as never, p).evaluateRow(
      'location',
      5,
      false,
    )

    const hostRes = mockRes()
    await controller().list(
      {
        principal: p,
        query: { hostType: 'location', hostSlug: 'locationslug1234567890' },
      } as unknown as Request,
      hostRes,
      vi.fn(),
    )
    const linkedRes = mockRes()
    await controller().list(
      {
        principal: p,
        query: { linkedContractSlug: 'contractslug1234567890' },
      } as unknown as Request,
      linkedRes,
      vi.fn(),
    )

    expect(hostRes.statusCode).toBe(200)
    expect(linkedRes.statusCode).toBe(200)
    expect(linkedRes.body).toEqual(hostRes.body)
    const [item] = linkedRes.body as Array<Record<string, unknown>>
    expect(item).toMatchObject({
      canReveal: expected.canReveal,
      canWrite: expected.canWrite,
      credentialType: 'utility_account',
      linkedContract: {
        visible: true,
        slug: 'contractslug1234567890',
        active: true,
        needsRelink: false,
      },
    })
  })

  it('BH201P-4: emits redacted { visible: false } on host list, org list, create, patch, and rotateSecret', async () => {
    const row = makeCredRow()
    const redacted = { visible: false as const }
    hydrateLinksMock.mockImplementation(
      async (_ds: unknown, _p: unknown, rows: Array<{ id: number }>) => {
        return new Map(rows.map((r) => [r.id, redacted]))
      },
    )
    credRepo.find.mockResolvedValue([row])
    credRepo.findOne.mockResolvedValue(row)

    const p = principal()
    const c = controller()

    // 1. Host list
    const hostListRes = mockRes()
    await c.list(
      {
        principal: p,
        query: { hostType: 'location', hostSlug: 'locationslug1234567890' },
      } as unknown as Request,
      hostListRes,
      vi.fn(),
    )
    expect((hostListRes.body as Array<{ linkedContract: unknown }>)[0]?.linkedContract).toEqual({
      visible: false,
    })

    // 2. Org-wide list
    const orgListRes = mockRes()
    await c.list({ principal: p, query: {} } as unknown as Request, orgListRes, vi.fn())
    expect((orgListRes.body as Array<{ linkedContract: unknown }>)[0]?.linkedContract).toEqual({
      visible: false,
    })

    // 3. Create
    const createRes = mockRes()
    await c.create(
      {
        principal: p,
        body: {
          hostType: 'location',
          hostSlug: 'locationslug1234567890',
          credentialType: 'utility_account',
          linkedContractSlug: 'contractslug1234567890',
          label: 'Electric',
          password: 'password1234',
        },
        audit: { log: vi.fn() },
      } as unknown as Request,
      createRes,
      vi.fn(),
    )
    expect(createRes.statusCode).toBe(201)
    expect((createRes.body as { linkedContract: unknown }).linkedContract).toEqual({
      visible: false,
    })
    expect(
      Object.keys((createRes.body as { linkedContract: Record<string, unknown> }).linkedContract),
    ).toEqual(['visible'])

    // 4. Patch
    const patchRes = mockRes()
    await c.update(
      {
        principal: p,
        params: { slug: row.slug },
        body: { label: 'Renamed Electric' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      patchRes,
      vi.fn(),
    )
    expect(patchRes.statusCode).toBe(200)
    expect((patchRes.body as { linkedContract: unknown }).linkedContract).toEqual({
      visible: false,
    })

    // 5. Rotate
    const rotateRes = mockRes()
    await c.rotateSecret(
      {
        principal: p,
        params: { slug: row.slug },
        body: { password: 'newpassword123' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      rotateRes,
      vi.fn(),
    )
    expect(rotateRes.statusCode).toBe(200)
    expect((rotateRes.body as { linkedContract: unknown }).linkedContract).toEqual({
      visible: false,
    })
  })

  it('BH201P-1(a): read-level switched user gets identical 403 for real vs fake contract slug before contract lookup', async () => {
    effectiveWrite.mockImplementation(async (_ds, _p, res) => {
      ;(res as ReturnType<typeof mockRes>).status(403).json({
        type: '/problems/cross-org-denied',
        status: 403,
        title: 'Write access denied',
      })
      return false
    })
    const c = controller()
    const realRes = mockRes()
    const fakeRes = mockRes()
    for (const [slug, res] of [
      ['contractslug1234567890', realRes],
      ['fakeslug12345678901234', fakeRes],
    ] as const) {
      await c.create(
        {
          principal: principal({ isAdmin: false, isCrossOrg: true }),
          body: {
            hostType: 'location',
            hostSlug: 'locationslug1234567890',
            credentialType: 'utility_account',
            linkedContractSlug: slug,
            label: 'Test',
            password: 'password1234',
          },
          audit: { log: vi.fn() },
        } as unknown as Request,
        res,
        vi.fn(),
      )
    }
    expect(realRes.statusCode).toBe(403)
    expect(fakeRes.statusCode).toBe(403)
    expect(realRes.body).toEqual(fakeRes.body)
    expect(validateLinkMock).not.toHaveBeenCalled()
    expect(encryptedFields.encrypt).not.toHaveBeenCalled()
    expect(credRepo.save).not.toHaveBeenCalled()
  })

  it('BH201P-1(b): deactivated credential patched with a link returns 404 before contract lookup', async () => {
    credRepo.findOne.mockResolvedValue(makeCredRow({ deactivatedAt: new Date() }))
    const res = mockRes()
    await controller().update(
      {
        principal: principal(),
        params: { slug: 'credslug123456789012345' },
        body: { linkedContractSlug: 'contractslug1234567890' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(404)
    expect(validateLinkMock).not.toHaveBeenCalled()
    expect(credRepo.save).not.toHaveBeenCalled()
  })

  it('BH201P-1(c): create naming another org location with a link returns 404 before contract lookup', async () => {
    locationRepo.findOne.mockResolvedValue(null)
    const res = mockRes()
    await controller().create(
      {
        principal: principal(),
        body: {
          hostType: 'location',
          hostSlug: 'otherorgloc12345678901',
          credentialType: 'utility_account',
          linkedContractSlug: 'contractslug1234567890',
          label: 'Other Org',
          password: 'password1234',
        },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(404)
    expect(validateLinkMock).not.toHaveBeenCalled()
    expect(encryptedFields.encrypt).not.toHaveBeenCalled()
  })

  it('AC5: create audit omits preview and logs credentialType + linkedContractSlug; update logs diffs', async () => {
    const audit = { log: vi.fn() }
    const c = controller()
    const createRes = mockRes()
    await c.create(
      {
        principal: principal(),
        body: {
          hostType: 'location',
          hostSlug: 'locationslug1234567890',
          credentialType: 'utility_account',
          linkedContractSlug: 'contractslug1234567890',
          label: 'Electric',
          password: 'SecretValue9876',
        },
        audit,
      } as unknown as Request,
      createRes,
      vi.fn(),
    )
    expect(createRes.statusCode).toBe(201)
    const createAuditArg = audit.log.mock.calls[0]?.[0] as {
      action: string
      details: Record<string, unknown>
    }
    expect(createAuditArg.action).toBe('EXTERNAL_CREDENTIAL_CREATED')
    expect(createAuditArg.details).not.toHaveProperty('preview')
    expect(createAuditArg.details).toMatchObject({
      credentialType: 'utility_account',
      linkedContractSlug: 'contractslug1234567890',
    })

    // Update: unlink + change credentialType
    const existing = makeCredRow({ credentialType: 4, linkedVendorContractId: 500 })
    credRepo.findOne.mockResolvedValue(existing)
    loadContractSlugMock.mockResolvedValue('contractslug1234567890')
    audit.log.mockClear()

    const patchRes = mockRes()
    await c.update(
      {
        principal: principal(),
        params: { slug: existing.slug },
        body: { credentialType: 'vendor_portal', linkedContractSlug: null },
        audit,
      } as unknown as Request,
      patchRes,
      vi.fn(),
    )
    expect(patchRes.statusCode).toBe(200)
    const patchAuditArg = audit.log.mock.calls[0]?.[0] as {
      action: string
      details: Record<string, unknown>
    }
    expect(patchAuditArg.action).toBe('EXTERNAL_CREDENTIAL_UPDATED')
    expect(patchAuditArg.details).toMatchObject({
      credentialTypeChange: { from: 'utility_account', to: 'vendor_portal' },
      linkedContractChange: { from: 'contractslug1234567890', to: null },
    })
  })

  it('resolves all six host types and null/deactivated/fallback-label edges via externalCredentialHostResolver', async () => {
    const p = principal()
    for (const [hostType, slug, id] of [
      ['org', 'practiceorgslug1234567', 5],
      ['location', 'locationslug1234567890', 30],
      ['equipment', 'equipslug1234567890123', 60],
      ['vendor_contract', 'contractslug1234567890', 500],
      ['ops_license', 'licslug123456789012345', 70],
      ['vendor', 'vendorslug123456789012', 80],
    ] as const) {
      const bySlug = await resolveHost(dataSource as never, hostType, slug, p)
      const byId = await resolveHostById(dataSource as never, hostType, id, 5)
      expect(bySlug, `resolveHost(${hostType})`).not.toBeNull()
      expect(byId, `resolveHostById(${hostType})`).toEqual(bySlug)
    }

    // Fallback label branches (empty make/model, empty description, empty issuingAuthority)
    equipmentRepo.findOne.mockResolvedValueOnce({
      id: 61,
      slug: 'eqbare1234567890123456',
      make: null,
      model: '',
      orgId: 5,
      deactivatedAt: null,
    })
    expect((await resolveHostById(dataSource as never, 'equipment', 61, 5))?.hostLabel).toBe(
      'eqbare1234567890123456',
    )
    contractRepo.findOne.mockResolvedValueOnce({
      id: 501,
      slug: 'cbare12345678901234567',
      description: '   ',
      orgId: 5,
      deactivatedAt: null,
    })
    expect((await resolveHostById(dataSource as never, 'vendor_contract', 501, 5))?.hostLabel).toBe(
      'cbare12345678901234567',
    )
    licenseRepo.findOne.mockResolvedValueOnce({
      id: 71,
      slug: 'lbare12345678901234567',
      issuingAuthority: '  ',
      licenseNumber: 'LIC-99',
      orgId: 5,
      deactivatedAt: null,
    })
    expect((await resolveHostById(dataSource as never, 'ops_license', 71, 5))?.hostLabel).toBe(
      'LIC-99',
    )

    // Null / deactivated returns for all six host types
    orgRepo.findOne.mockResolvedValue(null)
    locationRepo.findOne.mockResolvedValue(null)
    equipmentRepo.findOne.mockResolvedValue(null)
    contractRepo.findOne.mockResolvedValue(null)
    licenseRepo.findOne.mockResolvedValue(null)
    vendorRepo.findOne.mockResolvedValue(null)
    for (const hostType of [
      'org',
      'location',
      'equipment',
      'vendor_contract',
      'ops_license',
      'vendor',
    ] as const) {
      expect(await resolveHost(dataSource as never, hostType, 'missing', p)).toBeNull()
      expect(await resolveHostById(dataSource as never, hostType, 999, 5)).toBeNull()
    }

    // Unknown host type code throws
    expect(() => hostTypeKey(999)).toThrow(/Unknown external credential host type code 999/)
  })
})
