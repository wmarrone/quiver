import type { Request, Response } from 'express'
import express from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DOCUMENT_HOST_TYPE_BY_KEY,
  DOCUMENT_STATUS_BY_KEY,
  DOCUMENT_TYPE_BY_KEY,
  PLATFORM_ORG_TYPE_CODE,
} from '@quiver/types'
import { createDocumentController } from '../../controllers/documentController'
import { createDocumentsRouter } from '../../routes/documents'
import type { DocumentStorageService } from '../../services/documents/DocumentStorageService'
import type { Principal } from '../../types/principal'

vi.mock('../../services/operational/readableOpsScope', () => ({
  readableOpsScope: vi.fn(),
  resolveReadableOpsScopeOrgIds: vi.fn(async () => [1, 10]),
}))

const mockIsFeatureEnabled = vi.fn(async (key: string) => key !== 'never')

vi.mock('../../services/featureAccess/FeatureAccessResolver', () => ({
  FeatureAccessResolver: vi.fn().mockImplementation(() => ({
    isFeatureEnabled: (key: string) => mockIsFeatureEnabled(key),
  })),
}))

import { readableOpsScope } from '../../services/operational/readableOpsScope'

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
    setHeader(name: string, value: string) {
      this.headers[name.toLowerCase()] = value
      return this
    },
    send(payload?: unknown) {
      if (payload !== undefined) this.body = payload
      return this
    },
  }
  return res as unknown as Response & {
    statusCode: number
    body: unknown
    headers: Record<string, string>
  }
}

function practicePrincipal(overrides: Partial<Principal> = {}): Principal {
  return {
    userId: 10,
    orgId: 5,
    orgSlug: 'practiceorgslug1234567',
    isAdmin: false,
    isProvider: false,
    roleKeys: ['org_user'],
    orgType: 2,
    effectiveOrgId: 5,
    effectiveOrgSlug: 'practiceorgslug1234567',
    effectiveOrgType: 2,
    isCrossOrg: false,
    canAccessPhi: false,
    homeUserId: 10,
    homeOrgId: 5,
    homeOrgSlug: 'practiceorgslug1234567',
    homeOrgType: 2,
    homeIsAdmin: false,
    homeIsProvider: false,
    homeRoleKeys: ['org_user'],
    actingAsUserId: null,
    nonclinicalScope: { kind: 'unrestricted' },
    ...overrides,
  }
}

function operatorPrincipal(): Principal {
  return practicePrincipal({
    homeIsAdmin: true,
    homeOrgType: PLATFORM_ORG_TYPE_CODE,
    homeOrgId: 1,
    homeOrgSlug: 'platformorgslug12345678',
    homeRoleKeys: ['org_admin'],
    isAdmin: true,
    roleKeys: ['org_admin'],
  })
}

type RepoFns = {
  findOne: ReturnType<typeof vi.fn>
  find: ReturnType<typeof vi.fn>
  create: ReturnType<typeof vi.fn>
  save: ReturnType<typeof vi.fn>
  createQueryBuilder: ReturnType<typeof vi.fn>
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
    createQueryBuilder: vi.fn(),
    ...partial,
  }
}

describe('documentController', () => {
  const storage: DocumentStorageService = {
    getExpiresInSeconds: () => 300,
    presignPost: vi.fn().mockResolvedValue({
      url: 'https://s3.example/post',
      fields: { key: 'org/key', 'Content-Type': 'application/pdf' },
    }),
    presignGet: vi.fn().mockResolvedValue('https://s3.example/get'),
    getObjectPrefix: vi.fn().mockResolvedValue(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])),
    listKeyVersions: vi.fn().mockResolvedValue([]),
    deleteKeyVersion: vi.fn().mockResolvedValue(undefined),
    getObjectBytes: vi.fn().mockResolvedValue({
      bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
      contentType: 'application/pdf',
      contentLength: 4,
    }),
    headObject: vi.fn().mockResolvedValue({
      exists: true,
      contentLength: 4,
      contentType: 'application/pdf',
      versionId: 'ver-1',
      etag: '"abc"',
    }),
  } as unknown as DocumentStorageService

  let orgRepo: RepoFns
  let locationRepo: RepoFns
  let documentRepo: RepoFns
  let dataSource: {
    getRepository: ReturnType<typeof vi.fn>
    query: ReturnType<typeof vi.fn>
    transaction: (fn: (manager: unknown) => Promise<unknown>) => Promise<unknown>
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockIsFeatureEnabled.mockImplementation(async (key: string) => key !== 'never')
    orgRepo = makeRepo({
      findOne: vi.fn().mockResolvedValue({
        id: 5,
        slug: 'practiceorgslug1234567',
        name: 'Practice Org',
        deactivatedAt: null,
      }),
    })
    locationRepo = makeRepo({
      findOne: vi.fn().mockResolvedValue({
        id: 20,
        slug: 'locabcdefghijklmnopqrs1',
        name: 'Main Clinic',
        orgId: 5,
        deactivatedAt: null,
      }),
    })
    documentRepo = makeRepo()
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('COUNT')) return [{ n: 0 }]
      if (sql.includes('UPDATE')) return { affectedRows: 1 }
      return []
    })
    dataSource = {
      query,
      transaction: async (fn: (manager: unknown) => Promise<unknown>) =>
        fn({
          query,
          getRepository: (entity: unknown) => dataSource.getRepository(entity),
        }),
      getRepository: vi.fn((entity: { name?: string } | ((...args: never[]) => unknown)) => {
        const name =
          typeof entity === 'function' ? entity.name : ((entity as { name?: string }).name ?? '')
        if (name === 'Org') return orgRepo
        if (name === 'Location') return locationRepo
        if (name === 'Document') return documentRepo
        if (name === 'User') return makeRepo({ find: vi.fn().mockResolvedValue([]) })
        if (name === 'Equipment') return makeRepo({ findOne: vi.fn().mockResolvedValue(null) })
        if (name === 'VendorContract') return makeRepo({ findOne: vi.fn().mockResolvedValue(null) })
        if (name === 'OpsLicense') return makeRepo({ findOne: vi.fn().mockResolvedValue(null) })
        return makeRepo()
      }),
    }
  })

  it('create returns pending document and an upload credential for a valid location host (operator)', async () => {
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    const req = {
      principal: operatorPrincipal(),
      body: {
        hostType: 'location',
        hostSlug: 'locabcdefghijklmnopqrs1',
        documentType: 'contract',
        title: 'Lease PDF',
        fileName: 'lease.pdf',
        contentType: 'application/pdf',
        byteSize: 1024,
      },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.create(req, res, vi.fn())

    expect(res.statusCode).toBe(201)
    const body = res.body as {
      document: { status: string; title: string }
      upload: { url: string; fields: Record<string, string>; expiresInSeconds: number }
    }
    expect(body.upload.url).toBe('https://s3.example/post')
    expect(body.upload.expiresInSeconds).toBe(300)
    expect(body.document.status).toBe('pending')
    expect(body.document.title).toBe('Lease PDF')
    expect(storage.presignPost).toHaveBeenCalled()
    expect(documentRepo.save).toHaveBeenCalled()
  })

  it('create 404s when host location is missing', async () => {
    locationRepo.findOne = vi.fn().mockResolvedValue(null)
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    const req = {
      principal: operatorPrincipal(),
      body: {
        hostType: 'location',
        hostSlug: 'missinghostslug00000001',
        documentType: 'other',
        title: 'X',
        fileName: 'x.pdf',
        contentType: 'application/pdf',
        byteSize: 10,
      },
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.create(req, res, vi.fn())
    expect(res.statusCode).toBe(404)
  })

  it('confirm promotes pending → stored when HeadObject matches size', async () => {
    const pendingCode = DOCUMENT_STATUS_BY_KEY.get('pending')!.code
    const hostCode = DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code
    const typeCode = DOCUMENT_TYPE_BY_KEY.get('contract')!.code
    documentRepo.findOne = vi.fn().mockResolvedValue({
      id: 7,
      slug: 'docabcdefghijklmnopqrs12',
      orgId: 5,
      hostType: hostCode,
      hostId: 20,
      documentType: typeCode,
      title: 'Lease',
      fileName: 'lease.pdf',
      contentType: 'application/pdf',
      byteSize: '4',
      storageKey: 'org/practice/contract/location/loc/doc__lease.pdf',
      status: pendingCode,
      uploadedByUserId: 10,
      notes: null,
      deactivatedAt: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    })

    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    const req = {
      principal: operatorPrincipal(),
      params: { slug: 'docabcdefghijklmnopqrs12' },
      body: {},
      audit: { log: vi.fn() },
    } as unknown as Request

    await c.confirm(req, res, vi.fn())

    expect(res.statusCode).toBe(200)
    const body = res.body as { status: string; byteSize: number }
    expect(body.status).toBe('stored')
    expect(body.byteSize).toBe(4)
    expect(storage.headObject).toHaveBeenCalled()
  })

  it('confirm 409s when object is missing in S3', async () => {
    ;(storage.headObject as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      exists: false,
      contentLength: null,
      contentType: null,
    })
    const pendingCode = DOCUMENT_STATUS_BY_KEY.get('pending')!.code
    documentRepo.findOne = vi.fn().mockResolvedValue({
      id: 7,
      slug: 'docabcdefghijklmnopqrs12',
      orgId: 5,
      hostType: DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code,
      hostId: 20,
      documentType: DOCUMENT_TYPE_BY_KEY.get('other')!.code,
      title: 'X',
      fileName: 'x.pdf',
      contentType: 'application/pdf',
      byteSize: '10',
      storageKey: 'k',
      status: pendingCode,
      uploadedByUserId: 10,
      notes: null,
      deactivatedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.confirm(
      {
        principal: operatorPrincipal(),
        params: { slug: 'docabcdefghijklmnopqrs12' },
        body: {},
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(409)
  })

  it('confirm 409s when Content-Type does not match stored type', async () => {
    ;(storage.headObject as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      exists: true,
      contentLength: 1024,
      contentType: 'image/png',
    })
    const pendingCode = DOCUMENT_STATUS_BY_KEY.get('pending')!.code
    documentRepo.findOne = vi.fn().mockResolvedValue({
      id: 7,
      slug: 'docabcdefghijklmnopqrs12',
      orgId: 5,
      hostType: DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code,
      hostId: 20,
      documentType: DOCUMENT_TYPE_BY_KEY.get('other')!.code,
      title: 'X',
      fileName: 'x.pdf',
      contentType: 'application/pdf',
      byteSize: '1024',
      storageKey: 'k',
      status: pendingCode,
      uploadedByUserId: 10,
      notes: null,
      deactivatedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.confirm(
      {
        principal: operatorPrincipal(),
        params: { slug: 'docabcdefghijklmnopqrs12' },
        body: {},
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(409)
  })

  it('list with ownerPracticeSlug scopes to that practice org host documents', async () => {
    ;(readableOpsScope as ReturnType<typeof vi.fn>).mockResolvedValue({
      self: { id: 1, slug: 'networkslug12345678901', name: 'Network', type: 1 },
      practices: [{ id: 10, slug: 'hubpracticeslug1234567', name: 'Hub', type: 2 }],
      scopeOrgIds: [1, 10],
      canOwnNetworkScope: true,
      operationalScopeOrgCount: 1,
    })

    const qb = {
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
    }
    documentRepo.createQueryBuilder = vi.fn().mockReturnValue(qb)

    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.list(
      {
        principal: operatorPrincipal(),
        query: { ownerPracticeSlug: 'hubpracticeslug1234567' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )

    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual([])
    expect(qb.where).toHaveBeenCalledWith('d.orgId = :orgId', { orgId: 10 })
    const orgHost = DOCUMENT_HOST_TYPE_BY_KEY.get('org')!
    expect(qb.andWhere).toHaveBeenCalledWith('d.hostType = :ht', { ht: orgHost.code })
    expect(qb.andWhere).toHaveBeenCalledWith('d.hostId = :hid', { hid: 10 })
  })

  it('list with ownerPracticeSlug 404s when practice is outside ops scope', async () => {
    ;(readableOpsScope as ReturnType<typeof vi.fn>).mockResolvedValue({
      self: { id: 1, slug: 'networkslug12345678901', name: 'Network', type: 1 },
      practices: [],
      scopeOrgIds: [1],
      canOwnNetworkScope: true,
      operationalScopeOrgCount: 0,
    })

    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.list(
      {
        principal: operatorPrincipal(),
        query: { ownerPracticeSlug: 'unknownpracticeslug123' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )

    expect(res.statusCode).toBe(404)
    expect(documentRepo.createQueryBuilder).not.toHaveBeenCalled()
  })

  it('list org-wide omits equipment hosts for facilities-only principals', async () => {
    mockIsFeatureEnabled.mockImplementation(
      async (key: string) => key === 'operational.facilities.manage',
    )
    const qb = {
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
    }
    documentRepo.createQueryBuilder = vi.fn().mockReturnValue(qb)

    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.list(
      {
        principal: practicePrincipal(),
        query: { scope: 'org' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )

    expect(res.statusCode).toBe(200)
    const hostFilter = qb.andWhere.mock.calls.find(
      (call: unknown[]) => call[0] === 'd.hostType IN (:...allowedHostTypes)',
    )
    expect(hostFilter).toBeTruthy()
    const codes = (hostFilter![1] as { allowedHostTypes: number[] }).allowedHostTypes
    expect(codes).toContain(DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code)
    expect(codes).not.toContain(DOCUMENT_HOST_TYPE_BY_KEY.get('equipment')!.code)
  })

  it('content rejects inline for Word documents', async () => {
    documentRepo.findOne = vi.fn().mockResolvedValue({
      id: 7,
      slug: 'docabcdefghijklmnopqrs12',
      orgId: 5,
      hostType: DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code,
      hostId: 20,
      documentType: DOCUMENT_TYPE_BY_KEY.get('other')!.code,
      title: 'Letter',
      fileName: 'letter.docx',
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      byteSize: '10',
      storageKey: 'k',
      status: DOCUMENT_STATUS_BY_KEY.get('stored')!.code,
      uploadedByUserId: null,
      notes: null,
      deactivatedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.content(
      {
        principal: operatorPrincipal(),
        params: { slug: 'docabcdefghijklmnopqrs12' },
        query: { disposition: 'inline' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )

    expect(res.statusCode).toBe(400)
    expect(storage.getObjectBytes).not.toHaveBeenCalled()
  })

  it('content streams object bytes with inline disposition and no-store cache', async () => {
    documentRepo.findOne = vi.fn().mockResolvedValue({
      id: 7,
      slug: 'docabcdefghijklmnopqrs12',
      orgId: 5,
      hostType: DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code,
      hostId: 20,
      documentType: DOCUMENT_TYPE_BY_KEY.get('contract')!.code,
      title: 'Lease',
      fileName: 'lease.pdf',
      contentType: 'application/pdf',
      byteSize: '4',
      storageKey: 'org/practice/contract/location/loc/doc__lease.pdf',
      status: DOCUMENT_STATUS_BY_KEY.get('stored')!.code,
      uploadedByUserId: 10,
      notes: null,
      deactivatedAt: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    })

    const auditLog = vi.fn()
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.content(
      {
        principal: operatorPrincipal(),
        params: { slug: 'docabcdefghijklmnopqrs12' },
        query: { disposition: 'inline' },
        audit: { log: auditLog },
      } as unknown as Request,
      res,
      vi.fn(),
    )

    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('application/pdf')
    expect(res.headers['content-disposition']).toBe('inline; filename="lease.pdf"')
    expect(res.headers['cache-control']).toBe('private, no-store')
    expect(res.headers['content-security-policy']).toBe("sandbox; default-src 'none'")
    expect(res.headers['cross-origin-resource-policy']).toBe('same-site')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(Buffer.isBuffer(res.body)).toBe(true)
    expect(storage.getObjectBytes).toHaveBeenCalledWith(
      'org/practice/contract/location/loc/doc__lease.pdf',
      undefined,
    )
    expect(storage.presignGet).not.toHaveBeenCalled()
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DOCUMENT_CONTENT_READ',
        resourceType: 'document',
        resourceId: 7,
        details: expect.objectContaining({
          slug: 'docabcdefghijklmnopqrs12',
          disposition: 'inline',
          hostType: 'location',
        }),
      }),
      expect.anything(),
    )
  })

  it('content 404s when the S3 object is missing', async () => {
    ;(storage.getObjectBytes as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null)
    documentRepo.findOne = vi.fn().mockResolvedValue({
      id: 7,
      slug: 'docabcdefghijklmnopqrs12',
      orgId: 5,
      hostType: DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code,
      hostId: 20,
      documentType: DOCUMENT_TYPE_BY_KEY.get('contract')!.code,
      title: 'Lease',
      fileName: 'lease.pdf',
      contentType: 'application/pdf',
      byteSize: '4',
      storageKey: 'k',
      status: DOCUMENT_STATUS_BY_KEY.get('stored')!.code,
      uploadedByUserId: null,
      notes: null,
      deactivatedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.content(
      {
        principal: operatorPrincipal(),
        params: { slug: 'docabcdefghijklmnopqrs12' },
        query: {},
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )

    expect(res.statusCode).toBe(404)
  })

  it('GET /:slug/download-url is gone (404)', async () => {
    const app = express()
    app.use((req, _res, next) => {
      ;(req as express.Request & { principal?: Principal }).principal = operatorPrincipal()
      next()
    })
    app.use('/api/documents', createDocumentsRouter(dataSource as never, storage))
    const res = await request(app).get('/api/documents/docabcdefghijklmnopqrs12/download-url')
    expect(res.status).toBe(404)
  })
})
