import type { Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY,
  PLATFORM_ORG_TYPE_CODE,
} from '@quiver/types'
import { createExternalCredentialController } from '../../controllers/externalCredentialController'
import type { Principal } from '../../types/principal'

vi.mock('../../services/featureAccess/FeatureAccessResolver', () => ({
  FeatureAccessResolver: vi.fn().mockImplementation(() => ({
    isFeatureEnabled: vi.fn().mockResolvedValue(true),
  })),
}))

vi.mock('../../services/operational/resolveOpsScope', () => ({
  resolveOpsScope: vi.fn(),
  resolveOpsScopeOrgIds: vi.fn(async () => [1, 5]),
}))

vi.mock('../../services/masterData/resolveMasterDataScope', () => ({
  resolveMasterDataScopeOrgIds: vi.fn(async () => [5]),
}))

vi.mock('../../services/externalCredentials/ExternalCredentialSecretWriter', () => ({
  putExternalCredentialSecret: vi.fn(async () => ({
    secretArn: 'arn:aws:secretsmanager:us-east-2:123:secret:test',
    secretName: 'quiver/dev/org/practice/external-credential/slug',
  })),
  getExternalCredentialSecret: vi.fn(async () => ({
    username: 'portal-user',
    password: 'revealed-secret',
  })),
  deleteExternalCredentialSecret: vi.fn(async () => undefined),
}))

import { resolveMasterDataScopeOrgIds } from '../../services/masterData/resolveMasterDataScope'
import {
  deleteExternalCredentialSecret,
  getExternalCredentialSecret,
  putExternalCredentialSecret,
} from '../../services/externalCredentials/ExternalCredentialSecretWriter'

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
    effectiveOrgId: 5,
    effectiveOrgSlug: 'practiceorgslug1234567',
    effectiveOrgType: 2,
    isCrossOrg: true,
    canAccessPhi: false,
    homeUserId: 10,
    homeOrgId: 1,
    homeOrgSlug: 'platformorgslug12345678',
    homeOrgType: PLATFORM_ORG_TYPE_CODE,
    homeIsAdmin: true,
    homeIsProvider: false,
    homeRoleKeys: ['org_admin'],
    actingAsUserId: null,
    nonclinicalScope: { kind: 'unrestricted' },
    ...overrides,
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
    passwordSecretArn: 'arn:secret',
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
  const secrets = { clearCache: vi.fn(), getSecretString: vi.fn() }
  const secretsManagerClient = {} as never

  beforeEach(() => {
    vi.clearAllMocks()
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
      secrets: secrets as never,
      secretsManagerClient,
    })
  }

  it('create stores secret, row, and initial rotation history', async () => {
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
    expect(putExternalCredentialSecret).toHaveBeenCalled()
    const putArgs = vi.mocked(putExternalCredentialSecret).mock.calls[0]!
    expect(putArgs[6]).toBeUndefined()
    expect(credRepo.save).toHaveBeenCalled()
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
    expect(putExternalCredentialSecret).not.toHaveBeenCalled()
  })

  it('rotateSecret appends a rotation history row with allowOverwrite', async () => {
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
    expect(putExternalCredentialSecret).toHaveBeenCalled()
    const putArgs = vi.mocked(putExternalCredentialSecret).mock.calls[0]!
    expect(putArgs[6]).toEqual({ allowOverwrite: true })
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
    expect(putExternalCredentialSecret).not.toHaveBeenCalled()
  })

  it('update patches metadata and syncs username to SM', async () => {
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
    expect(getExternalCredentialSecret).toHaveBeenCalled()
    expect(putExternalCredentialSecret).toHaveBeenCalled()
    const putArgs = vi.mocked(putExternalCredentialSecret).mock.calls[0]!
    expect(putArgs[5]).toEqual({ username: 'new-user', password: 'revealed-secret' })
    expect(putArgs[6]).toEqual({ allowOverwrite: true })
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

  it('update returns 502 when SM username sync fails', async () => {
    credRepo.findOne = vi.fn().mockResolvedValue(activeCredential())
    vi.mocked(putExternalCredentialSecret).mockRejectedValueOnce(new Error('SM down'))

    const c = controller()
    const res = mockRes()
    const req = {
      principal: operatorPrincipal(),
      params: { slug: 'credslug123456789012345' },
      body: { username: 'new-user' },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.update(req, res, vi.fn())

    expect(res.statusCode).toBe(502)
    expect(credRepo.save).not.toHaveBeenCalled()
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
    expect(getExternalCredentialSecret).toHaveBeenCalled()
    expect(res.body).toEqual({ username: 'acme', password: 'revealed-secret' })
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'EXTERNAL_CREDENTIAL_REVEALED' }),
      expect.anything(),
    )
  })

  it('remove deletes SM secret, soft-deactivates, nulls ARN', async () => {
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
    expect(deleteExternalCredentialSecret).toHaveBeenCalled()
    expect(credRepo.save).toHaveBeenCalled()
    const saved = credRepo.save.mock.calls[0]?.[0] as {
      deactivatedAt: Date | null
      passwordSecretArn: string | null
    }
    expect(saved.deactivatedAt).toBeInstanceOf(Date)
    expect(saved.passwordSecretArn).toBeNull()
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
    expect(deleteExternalCredentialSecret).not.toHaveBeenCalled()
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
})