import type { Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { createExternalCredentialController } from '../../controllers/externalCredentialController'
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

type WriteResponse = { status: (code: number) => { json: (body: unknown) => void } }

const crossOrgWrite = vi.hoisted(() =>
  vi.fn(async (_ds: unknown, _principal: unknown, _orgId: unknown, _res: WriteResponse) => true),
)
const effectiveWrite = vi.hoisted(() =>
  vi.fn(async (_ds: unknown, _principal: unknown, _res: WriteResponse) => true),
)
const checkCrossOrgWrite = vi.hoisted(() =>
  vi.fn(
    async (
      _ds: unknown,
      _principal: unknown,
      _orgId: unknown,
    ): Promise<{ status: number; type: string; title: string } | null> => null,
  ),
)
const checkEffectiveWrite = vi.hoisted(() =>
  vi.fn(
    async (
      _ds: unknown,
      _principal: unknown,
    ): Promise<{ status: number; type: string; title: string } | null> => null,
  ),
)

vi.mock('../../services/operational/readableOpsScope', () => ({
  resolveReadableOpsScopeOrgIds: vi.fn(async () => [1, 5, 7]),
}))

vi.mock('../../services/operational/opsScopeWriteTarget', () => ({
  assertCrossOrgWriteAccess: (
    dataSource: unknown,
    principal: unknown,
    orgId: unknown,
    res: WriteResponse,
  ) => crossOrgWrite(dataSource, principal, orgId, res),
  assertEffectiveOrgWriteAccess: (dataSource: unknown, principal: unknown, res: WriteResponse) =>
    effectiveWrite(dataSource, principal, res),
  checkCrossOrgWriteAccess: (dataSource: unknown, principal: unknown, orgId: unknown) =>
    checkCrossOrgWrite(dataSource, principal, orgId),
  checkEffectiveOrgWriteAccess: (dataSource: unknown, principal: unknown) =>
    checkEffectiveWrite(dataSource, principal),
}))

vi.mock('../../services/masterData/resolveMasterDataScope', () => ({
  resolveMasterDataScopeOrgIds: vi.fn(async () => [5]),
}))

import { resolveMasterDataScopeOrgIds } from '../../services/masterData/resolveMasterDataScope'
import { resolveReadableOpsScopeOrgIds } from '../../services/operational/readableOpsScope'
import { createCredentialRowAccessEvaluator } from '../../services/externalCredentials/externalCredentialAccess'

function locationCredential() {
  return activeCredential({
    hostType: EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get('location')!.code,
    hostId: 30,
    orgId: 5,
  })
}

function denyCrossOrgWrite() {
  crossOrgWrite.mockImplementationOnce(
    async (_ds: unknown, _principal: unknown, _orgId: unknown, res: WriteResponse) => {
      res.status(403).json({ type: '/problems/cross-org-denied', status: 403 })
      return false
    },
  )
}

function denyEffectiveWrite() {
  effectiveWrite.mockImplementation(
    async (_ds: unknown, _principal: unknown, res: WriteResponse) => {
      res.status(403).json({ type: '/problems/cross-org-denied', status: 403 })
      return false
    },
  )
}
import type { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import { FieldDecryptFailedError } from '../../services/crypto/EncryptedFieldService'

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
  return res as unknown as Response & {
    statusCode: number
    body: unknown
    headers: Record<string, string>
  }
}

function operatorPrincipal(overrides: Partial<Principal> = {}): Principal {
  return {
    userId: 10,
    orgId: 1,
    orgSlug: 'platformorgslug12345678',
    isAdmin: true,
    isProvider: false,
    roleKeys: ['org_admin'],
    orgType: PLATFORM_ORG_TYPE_CODE,
    orgIsPracticeGroup: false,
    effectiveOrgId: 5,
    effectiveOrgSlug: 'practiceorgslug1234567',
    effectiveOrgType: 2,
    isCrossOrg: true,
    canAccessPhi: false,
    homeUserId: 10,
    homeOrgId: 1,
    homeOrgSlug: 'platformorgslug12345678',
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

/** Read-level caller switched into the organization that owns the credential. */
function switchedReaderPrincipal(): Principal {
  return {
    ...practiceReaderPrincipal(),
    isAdmin: false,
    effectiveOrgId: 5,
    effectiveOrgSlug: 'practiceorgslug1234567',
    effectiveOrgType: 2,
    isCrossOrg: true,
    homeIsAdmin: false,
  }
}

/** Practice principal whose effectiveOrgId is not the vendor owning org. */
function practiceReaderPrincipal(): Principal {
  return operatorPrincipal({
    userId: 20,
    orgId: 7,
    orgSlug: 'otherpracticeslug123456',
    effectiveOrgId: 7,
    effectiveOrgSlug: 'otherpracticeslug123456',
    isCrossOrg: false,
    homeUserId: 20,
    homeOrgId: 7,
    homeOrgSlug: 'otherpracticeslug123456',
    homeOrgType: 2,
  })
}

type RepoFns = {
  findOne: ReturnType<typeof vi.fn>
  find: ReturnType<typeof vi.fn>
  create: ReturnType<typeof vi.fn>
  save: ReturnType<typeof vi.fn>
}

function makeRepo(partial: Partial<RepoFns> = {}): RepoFns {
  return {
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
    ...partial,
  }
}

function activeCredential(overrides: Record<string, unknown> = {}) {
  const hostCode = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get('vendor')!.code
  return {
    id: 7,
    slug: 'credslug123456789012345',
    orgId: 5,
    hostType: hostCode,
    hostId: 40,
    label: 'Warranty portal',
    portalUrl: null,
    username: 'acme',
    passwordCiphertext: 'v1:stored-ciphertext',
    passwordPreview: 'ab…12',
    passwordRotatedAt: new Date('2026-01-01T00:00:00.000Z'),
    notes: null,
    deactivatedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  }
}

describe('externalCredentialController', () => {
  let orgRepo: RepoFns
  let vendorRepo: RepoFns
  let locationRepo: RepoFns
  let credRepo: RepoFns
  let rotationRepo: RepoFns
  let userRepo: RepoFns
  let dataSource: { getRepository: ReturnType<typeof vi.fn> }

  /**
   * Fake KMS. `encrypt` returns a marker so a test can assert the row stored the
   * ciphertext rather than the plaintext, and `decrypt` returns the reveal value.
   */
  let encryptedFields: {
    encrypt: ReturnType<typeof vi.fn>
    decrypt: ReturnType<typeof vi.fn>
  }

  beforeEach(() => {
    vi.clearAllMocks()
    effectiveWrite.mockImplementation(async () => true)
    crossOrgWrite.mockImplementation(async () => true)
    checkEffectiveWrite.mockResolvedValue(null)
    checkCrossOrgWrite.mockResolvedValue(null)
    vi.mocked(resolveReadableOpsScopeOrgIds).mockResolvedValue([1, 5, 7])
    vi.mocked(resolveMasterDataScopeOrgIds).mockResolvedValue([5])
    encryptedFields = {
      encrypt: vi.fn(async () => 'v1:new-ciphertext'),
      decrypt: vi.fn(async () => 'revealed-secret'),
    }
    orgRepo = makeRepo({
      findOne: vi.fn().mockResolvedValue({
        id: 5,
        slug: 'practiceorgslug1234567',
        name: 'Practice Org',
        deactivatedAt: null,
      }),
    })
    vendorRepo = makeRepo({
      findOne: vi.fn().mockResolvedValue({
        id: 40,
        slug: 'vendorslug123456789012',
        name: 'Acme Hearing',
        orgId: 5,
        deactivatedAt: null,
      }),
    })
    locationRepo = makeRepo({
      findOne: vi.fn().mockResolvedValue({
        id: 30,
        slug: 'locationslug1234567890',
        name: 'Main Clinic',
        orgId: 5,
        deactivatedAt: null,
      }),
    })
    credRepo = makeRepo()
    rotationRepo = makeRepo()
    userRepo = makeRepo({
      find: vi.fn().mockResolvedValue([{ id: 10, slug: 'userslug12345678901234' }]),
    })
    dataSource = {
      getRepository: vi.fn((entity: { name?: string } | ((...args: never[]) => unknown)) => {
        const name =
          typeof entity === 'function' ? entity.name : ((entity as { name?: string }).name ?? '')
        if (name === 'Org') return orgRepo
        if (name === 'Vendor') return vendorRepo
        if (name === 'Location') return locationRepo
        if (name === 'ExternalCredential') return credRepo
        if (name === 'ExternalCredentialRotation') return rotationRepo
        if (name === 'User') return userRepo
        if (name === 'Equipment') return makeRepo({ findOne: vi.fn().mockResolvedValue(null) })
        if (name === 'VendorContract') return makeRepo({ findOne: vi.fn().mockResolvedValue(null) })
        if (name === 'OpsLicense') return makeRepo({ findOne: vi.fn().mockResolvedValue(null) })
        return makeRepo()
      }),
    }
  })

  function controller() {
    return createExternalCredentialController({
      dataSource: dataSource as never,
      encryptedFields: encryptedFields as unknown as EncryptedFieldService,
    })
  }

  it('create encrypts the password into the row and writes initial rotation history', async () => {
    const c = controller()
    const res = mockRes()
    const audit = { log: vi.fn() }
    const req = {
      principal: operatorPrincipal(),
      body: {
        hostType: 'vendor',
        hostSlug: 'vendorslug123456789012',
        label: 'Warranty portal',
        username: 'acme',
        password: 'password12',
        rotationNote: 'Initial set',
      },
      audit,
    } as unknown as Request

    await c.create(req, res, vi.fn())

    expect(res.statusCode).toBe(201)
    expect(encryptedFields.encrypt).toHaveBeenCalledWith(
      'password12',
      expect.objectContaining({ purpose: 'external_credential.password' }),
    )
    expect(credRepo.save).toHaveBeenCalled()
    const savedRow = credRepo.save.mock.calls[0]?.[0] as { passwordCiphertext: string }
    expect(savedRow.passwordCiphertext).toBe('v1:new-ciphertext')
    expect(rotationRepo.save).toHaveBeenCalled()
    const rotationArg = rotationRepo.create.mock.calls[0]?.[0] as {
      note: string | null
      passwordPreview: string
    }
    expect(rotationArg.note).toBe('Initial set')
    expect(rotationArg.passwordPreview).toContain('…')
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'EXTERNAL_CREDENTIAL_CREATED' }),
      expect.anything(),
    )
    const body = res.body as { label: string; passwordPreview: string }
    expect(body.label).toBe('Warranty portal')
    expect(body.passwordPreview).not.toContain('password12')
  })

  it('create on location host resolves via ops scope', async () => {
    const c = controller()
    const res = mockRes()
    const req = {
      principal: operatorPrincipal(),
      body: {
        hostType: 'location',
        hostSlug: 'locationslug1234567890',
        label: 'Clinic portal',
        password: 'password12',
      },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.create(req, res, vi.fn())

    expect(res.statusCode).toBe(201)
    expect(locationRepo.findOne).toHaveBeenCalled()
    const body = res.body as { hostType: string; hostSlug: string; hostLabel: string }
    expect(body.hostType).toBe('location')
    expect(body.hostSlug).toBe('locationslug1234567890')
    expect(body.hostLabel).toBe('Main Clinic')
  })

  it('create on shared vendor returns 403 when caller is not owning org', async () => {
    vi.mocked(resolveMasterDataScopeOrgIds).mockResolvedValueOnce([5, 7])

    const c = controller()
    const res = mockRes()
    const req = {
      principal: practiceReaderPrincipal(),
      body: {
        hostType: 'vendor',
        hostSlug: 'vendorslug123456789012',
        label: 'Warranty portal',
        password: 'password12',
      },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.create(req, res, vi.fn())

    expect(res.statusCode).toBe(403)
    expect(encryptedFields.encrypt).not.toHaveBeenCalled()
    expect(crossOrgWrite).not.toHaveBeenCalled()
  })

  it('rotateSecret re-encrypts and appends a rotation history row', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential())

    const c = controller()
    const res = mockRes()
    const audit = { log: vi.fn() }
    const req = {
      principal: operatorPrincipal(),
      params: { slug: 'credslug123456789012345' },
      body: { password: 'rotatedpass1', note: 'Vendor reset' },
      audit,
    } as unknown as Request

    await c.rotateSecret(req, res, vi.fn())

    expect(res.statusCode).toBe(200)
    expect(encryptedFields.encrypt).toHaveBeenCalledWith(
      'rotatedpass1',
      expect.objectContaining({ purpose: 'external_credential.password' }),
    )
    const savedRow = credRepo.save.mock.calls[0]?.[0] as { passwordCiphertext: string }
    expect(savedRow.passwordCiphertext).toBe('v1:new-ciphertext')
    expect(rotationRepo.save).toHaveBeenCalled()
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'EXTERNAL_CREDENTIAL_ROTATED' }),
      expect.anything(),
    )
  })

  it('rotateSecret on shared vendor returns 403 when caller is not owning org', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential())

    const c = controller()
    const res = mockRes()
    const req = {
      principal: practiceReaderPrincipal(),
      params: { slug: 'credslug123456789012345' },
      body: { password: 'rotatedpass1' },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.rotateSecret(req, res, vi.fn())

    expect(res.statusCode).toBe(403)
    expect(encryptedFields.encrypt).not.toHaveBeenCalled()
    expect(crossOrgWrite).not.toHaveBeenCalled()
  })

  it('rotateSecret denies a cross-org location credential', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(locationCredential())
    denyCrossOrgWrite()

    const c = controller()
    const res = mockRes()
    const req = {
      principal: practiceReaderPrincipal(),
      params: { slug: 'credslug123456789012345' },
      body: { password: 'rotatedpass1' },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.rotateSecret(req, res, vi.fn())

    expect(res.statusCode).toBe(403)
    expect(crossOrgWrite).toHaveBeenCalled()
    expect(encryptedFields.encrypt).not.toHaveBeenCalled()
  })

  it('update patches metadata without touching the password ciphertext', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential())

    const c = controller()
    const res = mockRes()
    const audit = { log: vi.fn() }
    const req = {
      principal: operatorPrincipal(),
      params: { slug: 'credslug123456789012345' },
      body: { label: 'Updated label', username: 'new-user' },
      audit,
    } as unknown as Request

    await c.update(req, res, vi.fn())

    expect(res.statusCode).toBe(200)
    // The username is a plain column now, so renaming it must not read or
    // rewrite the secret. The old Secrets Manager JSON payload forced a
    // decrypt-and-rewrite here, which was a second source of truth.
    expect(encryptedFields.decrypt).not.toHaveBeenCalled()
    expect(encryptedFields.encrypt).not.toHaveBeenCalled()
    const savedRow = credRepo.save.mock.calls[0]?.[0] as {
      username: string
      passwordCiphertext: string
    }
    expect(savedRow.username).toBe('new-user')
    expect(savedRow.passwordCiphertext).toBe('v1:stored-ciphertext')
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'EXTERNAL_CREDENTIAL_UPDATED',
        details: expect.objectContaining({
          changed: expect.arrayContaining(['label', 'username']),
        }),
      }),
      expect.anything(),
    )
    const body = res.body as { label: string }
    expect(body.label).toBe('Updated label')
  })

  it('create returns 502 and saves nothing when encryption fails', async () => {
    encryptedFields.encrypt.mockRejectedValueOnce(new Error('kms unavailable'))

    const c = controller()
    const res = mockRes()
    const req = {
      principal: operatorPrincipal(),
      body: {
        hostType: 'vendor',
        hostSlug: 'vendorslug123456789012',
        label: 'Warranty portal',
        password: 'password12',
      },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.create(req, res, vi.fn())

    expect(res.statusCode).toBe(502)
    expect(credRepo.save).not.toHaveBeenCalled()
    expect(rotationRepo.save).not.toHaveBeenCalled()
  })

  it('listRotations returns newest first with user slugs', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential())
    rotationRepo.find = vi.fn().mockResolvedValue([
      {
        id: 2,
        rotatedAt: new Date('2026-02-01T00:00:00.000Z'),
        rotatedByUserId: 10,
        passwordPreview: 'xy…99',
        note: 'Second',
      },
      {
        id: 1,
        rotatedAt: new Date('2026-01-01T00:00:00.000Z'),
        rotatedByUserId: 10,
        passwordPreview: 'ab…12',
        note: null,
      },
    ])

    const c = controller()
    const res = mockRes()
    const req = {
      principal: operatorPrincipal(),
      params: { slug: 'credslug123456789012345' },
    } as unknown as Request

    await c.listRotations(req, res, vi.fn())

    expect(res.statusCode).toBe(200)
    const body = res.body as Array<{
      id: number
      rotatedByUserSlug: string | null
      note: string | null
    }>
    expect(body).toHaveLength(2)
    expect(body[0]!.id).toBe(2)
    expect(body[0]!.rotatedByUserSlug).toBe('userslug12345678901234')
    expect(body[0]!.note).toBe('Second')
    expect(body[1]!.id).toBe(1)
  })

  it('reveal returns DB username and audits', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential())

    const c = controller()
    const res = mockRes()
    const audit = { log: vi.fn() }
    const req = {
      principal: operatorPrincipal(),
      params: { slug: 'credslug123456789012345' },
      audit,
    } as unknown as Request

    await c.reveal(req, res, vi.fn())

    expect(res.statusCode).toBe(200)
    expect(res.headers['Cache-Control']).toBe('no-store')
    expect(encryptedFields.decrypt).toHaveBeenCalledWith(
      'v1:stored-ciphertext',
      expect.objectContaining({ purpose: 'external_credential.password' }),
    )
    expect(res.body).toEqual({ username: 'acme', password: 'revealed-secret' })
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'EXTERNAL_CREDENTIAL_REVEALED' }),
      expect.anything(),
    )
  })

  it('reveal returns 502 rather than a blank password when decrypt fails', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential())
    encryptedFields.decrypt.mockRejectedValueOnce(new FieldDecryptFailedError())

    const c = controller()
    const res = mockRes()
    const req = {
      principal: operatorPrincipal(),
      params: { slug: 'credslug123456789012345' },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.reveal(req, res, vi.fn())

    expect(res.statusCode).toBe(502)
    expect(res.body).not.toMatchObject({ password: expect.anything() })
  })

  it('reveal returns 502 when the row has no stored ciphertext', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential({ passwordCiphertext: null }))

    const c = controller()
    const res = mockRes()
    const req = {
      principal: operatorPrincipal(),
      params: { slug: 'credslug123456789012345' },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.reveal(req, res, vi.fn())

    expect(res.statusCode).toBe(502)
    expect(encryptedFields.decrypt).not.toHaveBeenCalled()
  })

  it('reveal denies a cross-org location credential', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(locationCredential())
    denyCrossOrgWrite()

    const c = controller()
    const res = mockRes()
    const req = {
      principal: practiceReaderPrincipal(),
      params: { slug: 'credslug123456789012345' },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.reveal(req, res, vi.fn())

    expect(res.statusCode).toBe(403)
    expect(crossOrgWrite).toHaveBeenCalled()
    expect(encryptedFields.decrypt).not.toHaveBeenCalled()
  })

  it('create denies a cross-org location host', async () => {
    denyCrossOrgWrite()
    const c = controller()
    const res = mockRes()
    const req = {
      principal: practiceReaderPrincipal(),
      body: {
        hostType: 'location',
        hostSlug: 'locationslug1234567890',
        label: 'Clinic portal',
        password: 'password12',
      },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.create(req, res, vi.fn())

    expect(res.statusCode).toBe(403)
    expect(crossOrgWrite).toHaveBeenCalled()
    expect(encryptedFields.encrypt).not.toHaveBeenCalled()
  })

  it('update denies a cross-org location credential', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(locationCredential())
    denyCrossOrgWrite()
    const c = controller()
    const res = mockRes()
    const req = {
      principal: practiceReaderPrincipal(),
      params: { slug: 'credslug123456789012345' },
      body: { label: 'Renamed' },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.update(req, res, vi.fn())

    expect(res.statusCode).toBe(403)
    expect(crossOrgWrite).toHaveBeenCalled()
    expect(credRepo.save).not.toHaveBeenCalled()
  })

  it('does not consult cross-org write for a location credential in the caller org', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(locationCredential())
    const c = controller()
    const res = mockRes()
    const req = {
      principal: operatorPrincipal(),
      params: { slug: 'credslug123456789012345' },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.reveal(req, res, vi.fn())

    expect(res.statusCode).toBe(200)
    expect(crossOrgWrite).not.toHaveBeenCalled()
  })

  it('remove soft-deactivates and erases the password ciphertext', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential())

    const c = controller()
    const res = mockRes()
    const audit = { log: vi.fn() }
    const req = {
      principal: operatorPrincipal(),
      params: { slug: 'credslug123456789012345' },
      audit,
    } as unknown as Request

    await c.remove(req, res, vi.fn())

    expect(res.statusCode).toBe(204)
    expect(credRepo.save).toHaveBeenCalled()
    const saved = credRepo.save.mock.calls[0]?.[0] as {
      deactivatedAt: Date | null
      passwordCiphertext: string | null
    }
    expect(saved.deactivatedAt).toBeInstanceOf(Date)
    expect(saved.passwordCiphertext).toBeNull()
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'EXTERNAL_CREDENTIAL_DEACTIVATED' }),
      expect.anything(),
    )
  })

  it('remove on shared vendor returns 403 when caller is not owning org', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential())

    const c = controller()
    const res = mockRes()
    const req = {
      principal: practiceReaderPrincipal(),
      params: { slug: 'credslug123456789012345' },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.remove(req, res, vi.fn())

    expect(res.statusCode).toBe(403)
    expect(credRepo.save).not.toHaveBeenCalled()
    expect(crossOrgWrite).not.toHaveBeenCalled()
  })

  it('remove denies a cross-org location credential', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(locationCredential())
    denyCrossOrgWrite()

    const c = controller()
    const res = mockRes()
    const req = {
      principal: practiceReaderPrincipal(),
      params: { slug: 'credslug123456789012345' },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.remove(req, res, vi.fn())

    expect(res.statusCode).toBe(403)
    expect(crossOrgWrite).toHaveBeenCalled()
    expect(credRepo.save).not.toHaveBeenCalled()
  })

  it('create denies a read-level caller switched into the owning org', async () => {
    denyEffectiveWrite()
    const c = controller()
    const res = mockRes()
    await c.create(
      {
        principal: switchedReaderPrincipal(),
        body: {
          hostType: 'location',
          hostSlug: 'locationslug1234567890',
          label: 'Clinic portal',
          password: 'password12',
        },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(403)
    expect(effectiveWrite).toHaveBeenCalled()
    expect(crossOrgWrite).not.toHaveBeenCalled()
    expect(encryptedFields.encrypt).not.toHaveBeenCalled()
  })

  it('update denies a read-level caller switched into the owning org', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(locationCredential())
    denyEffectiveWrite()
    const c = controller()
    const res = mockRes()
    await c.update(
      {
        principal: switchedReaderPrincipal(),
        params: { slug: 'credslug123456789012345' },
        body: { label: 'Renamed' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(403)
    expect(effectiveWrite).toHaveBeenCalled()
    expect(crossOrgWrite).not.toHaveBeenCalled()
    expect(credRepo.save).not.toHaveBeenCalled()
  })

  it('rotateSecret denies a read-level caller switched into the owning org', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(locationCredential())
    denyEffectiveWrite()
    const c = controller()
    const res = mockRes()
    await c.rotateSecret(
      {
        principal: switchedReaderPrincipal(),
        params: { slug: 'credslug123456789012345' },
        body: { password: 'rotatedpass1' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(403)
    expect(effectiveWrite).toHaveBeenCalled()
    expect(crossOrgWrite).not.toHaveBeenCalled()
    expect(encryptedFields.encrypt).not.toHaveBeenCalled()
  })

  it('reveal denies a read-level caller switched into the owning org', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(locationCredential())
    denyEffectiveWrite()
    const c = controller()
    const res = mockRes()
    await c.reveal(
      {
        principal: switchedReaderPrincipal(),
        params: { slug: 'credslug123456789012345' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(403)
    expect(effectiveWrite).toHaveBeenCalled()
    expect(crossOrgWrite).not.toHaveBeenCalled()
    expect(encryptedFields.decrypt).not.toHaveBeenCalled()
  })

  it('remove denies a read-level caller switched into the owning org', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(locationCredential())
    denyEffectiveWrite()
    const c = controller()
    const res = mockRes()
    await c.remove(
      {
        principal: switchedReaderPrincipal(),
        params: { slug: 'credslug123456789012345' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(403)
    expect(effectiveWrite).toHaveBeenCalled()
    expect(crossOrgWrite).not.toHaveBeenCalled()
    expect(credRepo.save).not.toHaveBeenCalled()
  })

  it('denies a read-level caller switched into the vendor owning org', async () => {
    denyEffectiveWrite()
    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential())
    const c = controller()
    const slug = 'credslug123456789012345'
    const principal = switchedReaderPrincipal()
    const runs: Array<[(res: ReturnType<typeof mockRes>) => Promise<unknown>, string]> = [
      [
        (res) =>
          c.create(
            {
              principal,
              body: {
                hostType: 'vendor',
                hostSlug: 'vendorslug123456789012',
                label: 'Warranty portal',
                password: 'password12',
              },
              audit: { log: vi.fn() },
            } as unknown as Request,
            res,
            vi.fn(),
          ) as Promise<unknown>,
        'create',
      ],
      [
        (res) =>
          c.update(
            {
              principal,
              params: { slug },
              body: { label: 'Renamed' },
              audit: { log: vi.fn() },
            } as unknown as Request,
            res,
            vi.fn(),
          ) as Promise<unknown>,
        'update',
      ],
      [
        (res) =>
          c.rotateSecret(
            {
              principal,
              params: { slug },
              body: { password: 'rotatedpass1' },
              audit: { log: vi.fn() },
            } as unknown as Request,
            res,
            vi.fn(),
          ) as Promise<unknown>,
        'rotate',
      ],
      [
        (res) =>
          c.reveal(
            {
              principal,
              params: { slug },
              audit: { log: vi.fn() },
            } as unknown as Request,
            res,
            vi.fn(),
          ) as Promise<unknown>,
        'reveal',
      ],
      [
        (res) =>
          c.remove(
            {
              principal,
              params: { slug },
              audit: { log: vi.fn() },
            } as unknown as Request,
            res,
            vi.fn(),
          ) as Promise<unknown>,
        'remove',
      ],
    ]
    for (const [run, name] of runs) {
      const res = mockRes()
      await run(res)
      expect(res.statusCode, name).toBe(403)
      expect(res.body, name).toMatchObject({ type: '/problems/cross-org-denied', status: 403 })
    }
    expect(effectiveWrite).toHaveBeenCalled()
    expect(crossOrgWrite).not.toHaveBeenCalled()
    expect(encryptedFields.encrypt).not.toHaveBeenCalled()
    expect(encryptedFields.decrypt).not.toHaveBeenCalled()
    expect(credRepo.save).not.toHaveBeenCalled()
  })

  it('omits a credential outside the readable scope from lookup and list', async () => {
    const outside = locationCredential()
    outside.orgId = 99
    outside.slug = 'outsideslug123456789012'
    const inside = locationCredential()
    const matchesClause = (
      row: { orgId: number; hostType: number; slug: string },
      clause: { orgId?: unknown; hostType?: unknown; slug?: unknown },
    ): boolean => {
      if (clause.slug != null && clause.slug !== row.slug) return false
      if (clause.hostType != null) {
        if (typeof clause.hostType === 'number') {
          if (clause.hostType !== row.hostType) return false
        } else if (typeof clause.hostType === 'object') {
          const op = clause.hostType as { type?: string; _type?: string; value?: unknown }
          const kind = op.type ?? op._type
          if (kind === 'not' && op.value === row.hostType) return false
        }
      }
      if (clause.orgId != null && typeof clause.orgId === 'object') {
        const record = clause.orgId as { value?: unknown; _value?: unknown }
        const ids = record.value ?? record._value
        if (Array.isArray(ids) && !ids.includes(row.orgId)) return false
      }
      return true
    }
    const matchesWhere = (
      row: { orgId: number; hostType: number; slug: string },
      where: unknown,
    ): boolean => {
      if (where == null) return true
      const clauses = Array.isArray(where) ? where : [where]
      return clauses.some((c) => matchesClause(row, c as Record<string, unknown>))
    }
    credRepo.findOne = vi.fn(async (opts: { where?: unknown }) =>
      matchesWhere(outside, opts.where) ? outside : null,
    )
    credRepo.find = vi.fn(async (opts: { where?: unknown }) =>
      [inside, outside].filter((row) => matchesWhere(row, opts.where)),
    )

    const c = controller()
    const revealRes = mockRes()
    await c.reveal(
      {
        principal: practiceReaderPrincipal(),
        params: { slug: outside.slug },
        audit: { log: vi.fn() },
      } as unknown as Request,
      revealRes,
      vi.fn(),
    )
    expect(revealRes.statusCode).toBe(404)

    const listRes = mockRes()
    await c.list(
      { principal: practiceReaderPrincipal(), query: {} } as unknown as Request,
      listRes,
      vi.fn(),
    )
    expect(listRes.statusCode).toBe(200)
    const listed = listRes.body as Array<{ slug: string }>
    expect(listed.map((row) => row.slug)).not.toContain(outside.slug)
    expect(listed.map((row) => row.slug)).toContain(inside.slug)
  })

  it('list without host returns org-wide registry across vendor and location hosts', async () => {
    const vendorCode = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get('vendor')!.code
    const locationCode = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get('location')!.code
    credRepo.find = vi.fn().mockResolvedValue([
      activeCredential({ id: 7, hostType: vendorCode, hostId: 40, label: 'Vendor portal' }),
      activeCredential({
        id: 8,
        slug: 'credslugloc1234567890123',
        hostType: locationCode,
        hostId: 30,
        label: 'Clinic portal',
      }),
    ])

    const c = controller()
    const res = mockRes()
    const req = {
      principal: operatorPrincipal(),
      query: {},
    } as unknown as Request

    await c.list(req, res, vi.fn())

    expect(res.statusCode).toBe(200)
    const body = res.body as Array<{ label: string; hostType: string; hostLabel: string }>
    expect(body).toHaveLength(2)
    expect(body.map((r) => r.hostType).sort()).toEqual(['location', 'vendor'])
    expect(body.find((r) => r.hostType === 'vendor')?.hostLabel).toBe('Acme Hearing')
    expect(body.find((r) => r.hostType === 'location')?.hostLabel).toBe('Main Clinic')
  })

  it('list returns 400 when hostSlug is set without hostType', async () => {
    const c = controller()
    const res = mockRes()
    const req = {
      principal: operatorPrincipal(),
      query: { hostSlug: 'vendorslug123456789012' },
    } as unknown as Request

    await c.list(req, res, vi.fn())

    expect(res.statusCode).toBe(400)
    expect(credRepo.find).not.toHaveBeenCalled()
  })

  it('create, update, and rotateSecret flags match the row access evaluator (single source of truth)', async () => {
    const principal = operatorPrincipal()
    const c = controller()
    const evaluator = createCredentialRowAccessEvaluator(dataSource as never, principal)
    const expected = await evaluator.evaluateRow(activeCredential({ orgId: 5 }))

    const createRes = mockRes()
    await c.create(
      {
        principal,
        body: {
          hostType: 'vendor',
          hostSlug: 'vendorslug123456789012',
          label: 'Warranty portal',
          username: 'acme',
          password: 'password12',
        },
        audit: { log: vi.fn() },
      } as unknown as Request,
      createRes,
      vi.fn(),
    )
    expect(createRes.statusCode).toBe(201)
    expect(createRes.body).toMatchObject({
      canReveal: expected.canReveal,
      canWrite: expected.canWrite,
    })

    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential())
    const updateRes = mockRes()
    await c.update(
      {
        principal,
        params: { slug: 'credslug123456789012345' },
        body: { label: 'Renamed portal' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      updateRes,
      vi.fn(),
    )
    expect(updateRes.statusCode).toBe(200)
    expect(updateRes.body).toMatchObject({
      canReveal: expected.canReveal,
      canWrite: expected.canWrite,
    })

    const rotateRes = mockRes()
    await c.rotateSecret(
      {
        principal,
        params: { slug: 'credslug123456789012345' },
        body: { password: 'rotatedpass1' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      rotateRes,
      vi.fn(),
    )
    expect(rotateRes.statusCode).toBe(200)
    expect(rotateRes.body).toMatchObject({
      canReveal: expected.canReveal,
      canWrite: expected.canWrite,
    })
  })

  it('reveal refuses upward vendor credential with 403 before host lookup and decrypt, writing denied audit', async () => {
    // Caller is org 7 (member practice); readable ops scope is [7], master-data includes parent org 5.
    vi.mocked(resolveReadableOpsScopeOrgIds).mockResolvedValue([7])
    vi.mocked(resolveMasterDataScopeOrgIds).mockResolvedValue([5, 7])
    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential({ orgId: 5 }))

    const c = controller()
    const res = mockRes()
    const audit = { log: vi.fn().mockResolvedValue(undefined) }
    const principal = practiceReaderPrincipal()

    await c.reveal(
      {
        principal,
        params: { slug: 'credslug123456789012345' },
        audit,
      } as unknown as Request,
      res,
      vi.fn(),
    )

    expect(res.statusCode).toBe(403)
    expect(res.body).toMatchObject({
      type: '/problems/forbidden',
      status: 403,
      detail:
        'Only the owning organization or an organization above it can reveal this credential.',
    })
    expect(vendorRepo.findOne).not.toHaveBeenCalled()
    expect(encryptedFields.decrypt).not.toHaveBeenCalled()
    expect(audit.log).toHaveBeenCalledTimes(1)
    expect(audit.log).toHaveBeenCalledWith(
      {
        action: 'EXTERNAL_CREDENTIAL_REVEAL_DENIED',
        resourceType: 'external_credential',
        resourceId: 7,
        details: {
          slug: 'credslug123456789012345',
          hostType: 'vendor',
          hostId: 40,
          owningOrgId: 5,
          reason: 'owning_org',
        },
      },
      principal,
    )
  })

  it('reveal allows downward vendor credential with direction down and omits label from audit details', async () => {
    // Caller is org 7; readable ops scope includes descendant org 5.
    vi.mocked(resolveReadableOpsScopeOrgIds).mockResolvedValue([7, 5])
    vi.mocked(resolveMasterDataScopeOrgIds).mockResolvedValue([7])
    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential({ orgId: 5 }))

    const c = controller()
    const res = mockRes()
    const audit = { log: vi.fn().mockResolvedValue(undefined) }
    const principal = practiceReaderPrincipal()

    await c.reveal(
      {
        principal,
        params: { slug: 'credslug123456789012345' },
        audit,
      } as unknown as Request,
      res,
      vi.fn(),
    )

    expect(res.statusCode).toBe(200)
    expect(res.headers['Cache-Control']).toBe('no-store')
    expect(res.body).toEqual({ username: 'acme', password: 'revealed-secret' })
    expect(audit.log).toHaveBeenCalledWith(
      {
        action: 'EXTERNAL_CREDENTIAL_REVEALED',
        resourceType: 'external_credential',
        resourceId: 7,
        details: {
          slug: 'credslug123456789012345',
          hostType: 'vendor',
          hostId: 40,
          hostSlug: 'vendorslug123456789012',
          owningOrgId: 5,
          direction: 'down',
        },
      },
      principal,
    )
    expect(audit.log.mock.calls[0]?.[0]?.details).not.toHaveProperty('label')
  })

  it('reveal fails closed with 500 when audit hook is missing or throws on allowed or denied reveal', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential({ orgId: 5 }))
    const c = controller()

    // Missing audit hook on allowed reveal: never decrypts.
    const missingAllowedRes = mockRes()
    await c.reveal(
      {
        principal: operatorPrincipal(),
        params: { slug: 'credslug123456789012345' },
      } as unknown as Request,
      missingAllowedRes,
      vi.fn(),
    )
    expect(missingAllowedRes.statusCode).toBe(500)
    expect(encryptedFields.decrypt).not.toHaveBeenCalled()
    expect(JSON.stringify(missingAllowedRes.body)).not.toContain('revealed-secret')

    // Throwing audit on allowed reveal: returns 500 without password.
    const throwingAllowedRes = mockRes()
    await c.reveal(
      {
        principal: operatorPrincipal(),
        params: { slug: 'credslug123456789012345' },
        audit: { log: vi.fn().mockRejectedValue(new Error('audit down')) },
      } as unknown as Request,
      throwingAllowedRes,
      vi.fn(),
    )
    expect(throwingAllowedRes.statusCode).toBe(500)
    expect(JSON.stringify(throwingAllowedRes.body)).not.toContain('revealed-secret')

    // Throwing audit on upward denied reveal: returns 500 without decrypting.
    encryptedFields.decrypt.mockClear()
    vi.mocked(resolveReadableOpsScopeOrgIds).mockResolvedValue([7])
    vi.mocked(resolveMasterDataScopeOrgIds).mockResolvedValue([5, 7])
    const throwingDeniedRes = mockRes()
    await c.reveal(
      {
        principal: practiceReaderPrincipal(),
        params: { slug: 'credslug123456789012345' },
        audit: { log: vi.fn().mockRejectedValue(new Error('audit down')) },
      } as unknown as Request,
      throwingDeniedRes,
      vi.fn(),
    )
    expect(throwingDeniedRes.statusCode).toBe(500)
    expect(encryptedFields.decrypt).not.toHaveBeenCalled()
  })

  it('masks upward vendor previews and sets canReveal/canWrite in host list, org-wide list, and rotations', async () => {
    vi.mocked(resolveReadableOpsScopeOrgIds).mockResolvedValue([7])
    vi.mocked(resolveMasterDataScopeOrgIds).mockResolvedValue([5, 7])
    const parentRow = activeCredential({ orgId: 5, passwordPreview: 'ab…12' })
    credRepo.find = vi.fn().mockResolvedValue([parentRow])
    credRepo.findOne = vi.fn().mockResolvedValue(parentRow)
    rotationRepo.find = vi.fn().mockResolvedValue([
      {
        id: 2,
        rotatedAt: new Date('2026-02-01T00:00:00.000Z'),
        rotatedByUserId: 10,
        passwordPreview: 'xy…99',
        note: 'Rotated',
      },
    ])

    const c = controller()
    const principal = practiceReaderPrincipal()

    // Host-scoped list: upward vendor row masked.
    const hostListRes = mockRes()
    await c.list(
      {
        principal,
        query: { hostType: 'vendor', hostSlug: 'vendorslug123456789012' },
      } as unknown as Request,
      hostListRes,
      vi.fn(),
    )
    expect(hostListRes.statusCode).toBe(200)
    expect(hostListRes.body).toMatchObject([
      { passwordPreview: '••••', canReveal: false, canWrite: false },
    ])

    // Org-wide list: upward vendor row masked.
    const orgListRes = mockRes()
    await c.list({ principal, query: {} } as unknown as Request, orgListRes, vi.fn())
    expect(orgListRes.statusCode).toBe(200)
    expect(orgListRes.body).toMatchObject([
      { passwordPreview: '••••', canReveal: false, canWrite: false },
    ])

    // Rotations: bare array, upward preview masked, canReveal false, no canWrite field.
    const rotRes = mockRes()
    await c.listRotations(
      { principal, params: { slug: 'credslug123456789012345' } } as unknown as Request,
      rotRes,
      vi.fn(),
    )
    expect(rotRes.statusCode).toBe(200)
    const rotBody = rotRes.body as Array<Record<string, unknown>>
    expect(rotBody).toHaveLength(1)
    expect(rotBody[0]).toMatchObject({ passwordPreview: '••••', canReveal: false })
    expect(rotBody[0]).not.toHaveProperty('canWrite')

    // Downward vendor row: preview unmasked, canReveal true, canWrite false.
    vi.mocked(resolveReadableOpsScopeOrgIds).mockResolvedValue([7, 5])
    const downRes = mockRes()
    await c.list({ principal, query: {} } as unknown as Request, downRes, vi.fn())
    expect(downRes.statusCode).toBe(200)
    expect(downRes.body).toMatchObject([
      { passwordPreview: 'ab…12', canReveal: true, canWrite: false },
    ])
  })

  it('excludes non-vendor credentials reachable only via master-data scope from list, rotations, and reveal', async () => {
    vi.mocked(resolveReadableOpsScopeOrgIds).mockResolvedValue([7])
    vi.mocked(resolveMasterDataScopeOrgIds).mockResolvedValue([5, 7])
    const parentLocRow = locationCredential()
    const matchesWhere = (row: { orgId: number; hostType: number }, where: unknown): boolean => {
      const clauses = Array.isArray(where) ? where : [where]
      return clauses.some((raw) => {
        const c = raw as {
          orgId?: { value?: number[] }
          hostType?: number | { type?: string; value?: number }
        }
        const htOk =
          typeof c.hostType === 'number'
            ? c.hostType === row.hostType
            : c.hostType?.type === 'not'
              ? c.hostType.value !== row.hostType
              : true
        const orgIds = c.orgId?.value
        const orgOk = Array.isArray(orgIds) ? orgIds.includes(row.orgId) : true
        return htOk && orgOk
      })
    }
    credRepo.find = vi.fn(async (opts: { where?: unknown }) =>
      [parentLocRow].filter((row) => matchesWhere(row, opts.where)),
    )
    credRepo.findOne = vi.fn(async (opts: { where?: unknown }) =>
      matchesWhere(parentLocRow, opts.where) ? parentLocRow : null,
    )

    const c = controller()
    const principal = practiceReaderPrincipal()

    const orgListRes = mockRes()
    await c.list({ principal, query: {} } as unknown as Request, orgListRes, vi.fn())
    expect(orgListRes.statusCode).toBe(200)
    expect(orgListRes.body).toEqual([])

    const rotRes = mockRes()
    await c.listRotations(
      { principal, params: { slug: 'credslug123456789012345' } } as unknown as Request,
      rotRes,
      vi.fn(),
    )
    expect(rotRes.statusCode).toBe(404)

    const revRes = mockRes()
    await c.reveal(
      {
        principal,
        params: { slug: 'credslug123456789012345' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      revRes,
      vi.fn(),
    )
    expect(revRes.statusCode).toBe(404)
    expect(encryptedFields.decrypt).not.toHaveBeenCalled()
  })
})
