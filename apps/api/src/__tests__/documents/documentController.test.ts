import { createHash } from 'node:crypto'
import { Readable, Writable } from 'node:stream'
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
    isFeatureEnabled: (k: string) => mockIsFeatureEnabled(k),
    isRoleEligible: (k: string) => mockIsFeatureEnabled(k),
    evaluateNetworkAssignment: async () => ({ granted: true }),
    evaluatePersonAssignment: async () => ({ granted: true }),
    evaluateFeatureGrant: async (k: string) => {
      const granted = await mockIsFeatureEnabled(k)
      return granted ? { granted: true } : { granted: false, reason: 'not-granted' }
    },
  })),
}))

import { readableOpsScope } from '../../services/operational/readableOpsScope'

function mockRes(options?: {
  abortAfterChunks?: number
  onChunk?: (chunk: Buffer) => void
  /** Skip retaining the body. The 100 MiB stream test must not copy every chunk. */
  discardBody?: boolean
}) {
  const chunks: Buffer[] = []
  const res = Object.assign(
    new Writable({
      write(chunk, _encoding, callback) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        options?.onChunk?.(buf)
        res.chunkCount += 1
        if (options?.discardBody !== true) {
          chunks.push(buf)
          res.body = Buffer.concat(chunks)
        }
        res.headersSent = true
        if (options?.abortAfterChunks != null && chunks.length >= options.abortAfterChunks) {
          res.destroy()
          callback(new Error('aborted'))
          return
        }
        callback()
      },
    }),
    {
      statusCode: 200,
      chunkCount: 0,
      body: null as unknown,
      headers: {} as Record<string, string>,
      headersSent: false,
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
      removeHeader(name: string) {
        delete this.headers[name.toLowerCase()]
        return this
      },
      send(payload?: unknown) {
        if (payload !== undefined) this.body = payload
        return this
      },
    },
  )
  return res as unknown as Response & {
    statusCode: number
    chunkCount: number
    body: unknown
    headers: Record<string, string>
    headersSent: boolean
    destroyed: boolean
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
    orgIsPracticeGroup: false,
    effectiveOrgId: 5,
    effectiveOrgSlug: 'practiceorgslug1234567',
    effectiveOrgType: 2,
    isCrossOrg: false,
    canAccessPhi: false,
    homeUserId: 10,
    homeOrgId: 5,
    homeOrgSlug: 'practiceorgslug1234567',
    homeOrgType: 2,
    homeOrgIsPracticeGroup: false,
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

function storedRow(overrides: Record<string, unknown> = {}) {
  return {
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
    storageVersionId: 'ver-1',
    status: DOCUMENT_STATUS_BY_KEY.get('stored')!.code,
    uploadedByUserId: 10,
    uploadedViaGrantId: null,
    notes: null,
    deactivatedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  }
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
    openObjectRead: vi.fn().mockImplementation(async () => ({
      body: Readable.from(Buffer.from([0x25, 0x50, 0x44, 0x46])),
      contentLength: 4,
    })),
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
    expect(qb.andWhere).toHaveBeenCalledWith('d.orgId = :orgId', { orgId: 10 })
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
    expect(storage.openObjectRead).not.toHaveBeenCalled()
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
    expect(storage.openObjectRead).toHaveBeenCalledWith(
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
    ;(storage.openObjectRead as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null)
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

  it('QVR-167-AC6 rejects report.html declared as a PDF on the create route', async () => {
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.create(
      {
        principal: operatorPrincipal(),
        body: {
          hostType: 'location',
          hostSlug: 'locabcdefghijklmnopqrs1',
          documentType: 'contract',
          title: 'Bad',
          fileName: 'report.html',
          contentType: 'application/pdf',
          byteSize: 4,
        },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(400)
    expect(storage.presignPost).not.toHaveBeenCalled()
  })

  it('QVR-167-AC18 returns 429 when the caller already has 20 active pending uploads', async () => {
    dataSource.query.mockImplementation(async (sql: string) => {
      if (sql.includes('uploaded_by_user_id') && sql.includes('deactivated_at IS NULL')) {
        return [{ n: 20 }]
      }
      if (sql.includes('COUNT')) return [{ n: 0 }]
      return []
    })
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.create(
      {
        principal: operatorPrincipal(),
        body: {
          hostType: 'location',
          hostSlug: 'locabcdefghijklmnopqrs1',
          documentType: 'contract',
          title: 'Over',
          fileName: 'lease.pdf',
          contentType: 'application/pdf',
          byteSize: 4,
        },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(429)
    expect(res.body).toMatchObject({ title: 'Too many pending uploads' })
  })

  it('QVR-167-AC18 does not count a reaped pending row toward the cap', async () => {
    dataSource.query.mockImplementation(async (sql: string) => {
      if (sql.includes('uploaded_by_user_id') && !sql.includes('deactivated_at IS NULL')) {
        return [{ n: 20 }]
      }
      if (sql.includes('COUNT')) return [{ n: 0 }]
      return []
    })
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.create(
      {
        principal: operatorPrincipal(),
        body: {
          hostType: 'location',
          hostSlug: 'locabcdefghijklmnopqrs1',
          documentType: 'contract',
          title: 'Ok',
          fileName: 'lease.pdf',
          contentType: 'application/pdf',
          byteSize: 4,
        },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(201)
  })

  it('GET /:slug/download-url returns a pinned attachment link', async () => {
    documentRepo.findOne = vi.fn().mockResolvedValue(storedRow())
    const app = express()
    app.use((req, _res, next) => {
      ;(req as express.Request & { principal?: Principal }).principal = operatorPrincipal()
      next()
    })
    app.use('/api/documents', createDocumentsRouter(dataSource as never, storage))
    const res = await request(app).get('/api/documents/docabcdefghijklmnopqrs12/download-url')
    expect(res.status).toBe(200)
    expect(res.body.contentType).toBe('application/pdf')
    expect(res.body.fileName).toBe('lease.pdf')
    expect(res.body.expiresInSeconds).toBeLessThanOrEqual(300)
    expect(storage.presignGet).toHaveBeenCalledWith(
      'k',
      'lease.pdf',
      expect.objectContaining({
        disposition: 'attachment',
        contentType: 'application/pdf',
        versionId: 'ver-1',
      }),
    )
  })

  it('QVR-167-AC11 returns 404 for a pending download link', async () => {
    documentRepo.findOne = vi
      .fn()
      .mockResolvedValue(storedRow({ status: DOCUMENT_STATUS_BY_KEY.get('pending')!.code }))
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.downloadUrl(principalReq(), res, vi.fn())
    expect(res.statusCode).toBe(404)
    expect(res.body).toMatchObject({
      type: '/problems/not-found',
      title: 'Document not found',
      status: 404,
    })
    expect((res.body as { detail?: string }).detail).toBeUndefined()
    expect(storage.presignGet).not.toHaveBeenCalled()
  })

  it('QVR-167-AC16 serves HTML bytes as an octet-stream attachment', async () => {
    documentRepo.findOne = vi
      .fn()
      .mockResolvedValue(storedRow({ contentType: 'text/html', fileName: 'page.html' }))
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.content(principalReq(), res, vi.fn())
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('application/octet-stream')
    expect(res.headers['content-disposition']).toContain('attachment')
    expect(res.headers['content-type']).not.toBe('text/html')
  })

  it('QVR-167-AC19 reads a legacy row that has no version id', async () => {
    ;(storage.headObject as ReturnType<typeof vi.fn>).mockImplementation(
      async (_key: string, versionId?: string | null) => ({
        exists: true,
        contentLength: 4,
        contentType: 'application/pdf',
        versionId: versionId && versionId.length > 0 ? versionId : 'latest',
        etag: '"e"',
      }),
    )
    documentRepo.findOne = vi.fn().mockResolvedValue(storedRow({ storageVersionId: null }))
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.downloadUrl(principalReq(), res, vi.fn())
    expect(res.statusCode).toBe(200)
    expect(storage.headObject).toHaveBeenCalledWith('k', null)
  })

  it('QVR-167-AC15 and AC20 use one sanitized name and the pinned version', async () => {
    const fileName = 'a\\b\u0001.png'
    documentRepo.findOne = vi
      .fn()
      .mockResolvedValue(storedRow({ fileName, contentType: 'image/jpeg' }))
    const c = createDocumentController(dataSource as never, storage)
    const download = mockRes()
    const content = mockRes()
    await c.downloadUrl(principalReq(), download, vi.fn())
    await c.content(principalReq({ query: { disposition: 'inline' } }), content, vi.fn())
    expect(download.body).toMatchObject({ fileName: 'ab.jpg' })
    expect(content.headers['content-disposition']).toBe('inline; filename="ab.jpg"')
    expect(storage.presignGet).toHaveBeenCalledWith(
      'k',
      'ab.jpg',
      expect.objectContaining({ versionId: 'ver-1', contentType: 'image/jpeg' }),
    )
    expect(storage.openObjectRead).toHaveBeenCalledWith('k', 'ver-1')
  })

  it('QVR-167-AC14 rejects a PDF whose leading bytes are a ZIP', async () => {
    ;(storage.getObjectPrefix as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
    )
    documentRepo.findOne = vi
      .fn()
      .mockResolvedValue(storedRow({ status: DOCUMENT_STATUS_BY_KEY.get('pending')!.code }))
    const audit = vi.fn()
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.confirm(principalReq({ audit: { log: audit } }), res, vi.fn())
    expect(res.statusCode).toBe(409)
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DOCUMENT_CONFIRM_REJECTED',
        details: expect.objectContaining({ reason: 'leading_bytes' }),
      }),
      expect.anything(),
    )
    const logged = JSON.stringify(audit.mock.calls)
    expect(logged).not.toContain('X-Amz-Signature')
    expect(logged).not.toContain('https://')
  })

  it('QVR-167-AC7 stores the version id when the prefix matches', async () => {
    documentRepo.findOne = vi
      .fn()
      .mockResolvedValue(
        storedRow({ status: DOCUMENT_STATUS_BY_KEY.get('pending')!.code, storageVersionId: null }),
      )
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.confirm(principalReq(), res, vi.fn())
    expect(res.statusCode).toBe(200)
    const updates = dataSource.query.mock.calls.map((call) => String(call[0]))
    expect(updates.some((sql) => sql.includes('storage_version_id'))).toBe(true)
  })

  it('QVR-167-AC9 returns the plain not-found body for each uploader mismatch', async () => {
    const pending = DOCUMENT_STATUS_BY_KEY.get('pending')!.code
    const stored = DOCUMENT_STATUS_BY_KEY.get('stored')!.code
    const cases = [
      { uploadedByUserId: 11, uploadedViaGrantId: null, authn: undefined, status: pending },
      {
        uploadedByUserId: 10,
        uploadedViaGrantId: 9,
        authn: undefined,
        status: pending,
      },
      {
        uploadedByUserId: 10,
        uploadedViaGrantId: null,
        authn: { method: 'assistant_bearer', grantId: 9 },
        status: pending,
      },
      {
        uploadedByUserId: 10,
        uploadedViaGrantId: 9,
        authn: { method: 'assistant_bearer', grantId: 4 },
        status: pending,
      },
      { uploadedByUserId: 11, uploadedViaGrantId: null, authn: undefined, status: stored },
    ]
    for (const item of cases) {
      documentRepo.findOne = vi.fn().mockResolvedValue(
        storedRow({
          status: item.status,
          uploadedByUserId: item.uploadedByUserId,
          uploadedViaGrantId: item.uploadedViaGrantId,
        }),
      )
      const audit = vi.fn()
      const c = createDocumentController(dataSource as never, storage)
      const res = mockRes()
      await c.confirm(
        principalReq({
          principal: practicePrincipal({ authn: item.authn as never }),
          audit: { log: audit },
        }),
        res,
        vi.fn(),
      )
      expect(res.statusCode).toBe(404)
      expect(res.body).toEqual({
        type: '/problems/not-found',
        title: 'Document not found',
        status: 404,
      })
      expect(audit).toHaveBeenCalledWith(
        expect.objectContaining({
          details: expect.objectContaining({ reason: 'not_uploader' }),
        }),
        expect.anything(),
      )
    }
  })

  it('QVR-167-AC9 lets the uploading session confirm and the same grant confirm', async () => {
    documentRepo.findOne = vi.fn().mockResolvedValue(
      storedRow({
        status: DOCUMENT_STATUS_BY_KEY.get('pending')!.code,
        uploadedViaGrantId: 9,
      }),
    )
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.confirm(
      principalReq({
        principal: practicePrincipal({
          authn: { method: 'assistant_bearer', grantId: 9 } as never,
        }),
      }),
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(200)
  })

  it('refuses confirm of a reaped row', async () => {
    documentRepo.findOne = vi.fn().mockResolvedValue(
      storedRow({
        status: DOCUMENT_STATUS_BY_KEY.get('pending')!.code,
        deactivatedAt: new Date('2026-06-01T00:00:00.000Z'),
      }),
    )
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.confirm(principalReq(), res, vi.fn())
    expect(res.statusCode).toBe(404)
    expect(storage.headObject).not.toHaveBeenCalled()
  })

  it('QVR-167-AC12 refuses confirm when the reaper deactivates the row after the object checks', async () => {
    const pending = DOCUMENT_STATUS_BY_KEY.get('pending')!.code
    let reaped = false
    documentRepo.findOne = vi.fn(async () =>
      storedRow({
        status: pending,
        storageVersionId: null,
        deactivatedAt: reaped ? new Date('2026-06-01T00:00:00.000Z') : null,
      }),
    )
    ;(storage.getObjectPrefix as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => {
      reaped = true
      return new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])
    })
    // Stand-in for the database: the flip only lands while the row is still active.
    dataSource.query.mockImplementation(async (sql: string) => {
      if (sql.includes('COUNT')) return [{ n: 0 }]
      if (sql.includes('SET status')) {
        return { affectedRows: reaped && sql.includes('deactivated_at IS NULL') ? 0 : 1 }
      }
      if (sql.includes('UPDATE')) return { affectedRows: 1 }
      return []
    })
    const audit = vi.fn()
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.confirm(principalReq({ audit: { log: audit } }), res, vi.fn())
    expect(res.statusCode).toBe(404)
    expect(res.body).toEqual({
      type: '/problems/not-found',
      title: 'Document not found',
      status: 404,
    })
    const actions = audit.mock.calls.map((call) => (call[0] as { action: string }).action)
    expect(actions).not.toContain('DOCUMENT_CONFIRMED')
  })

  it('QVR-167-AC8 denies create when the caller has no nonclinical access', async () => {
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.create(
      principalReq({
        principal: practicePrincipal({ nonclinicalScope: { kind: 'none' } }),
        body: {
          hostType: 'location',
          hostSlug: 'locabcdefghijklmnopqrs1',
          documentType: 'contract',
          title: 'Lease',
          fileName: 'lease.pdf',
          contentType: 'application/pdf',
          byteSize: 4,
        },
      }),
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(403)
  })

  it('QVR-167-AC8 denies the download link when the host feature is off', async () => {
    mockIsFeatureEnabled.mockResolvedValue(false)
    documentRepo.findOne = vi.fn().mockResolvedValue(storedRow())
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.downloadUrl(principalReq(), res, vi.fn())
    expect(res.statusCode).toBe(403)
    expect(storage.presignGet).not.toHaveBeenCalled()
  })

  it('QVR-167-AC8 still issues a download link when the assistant grant cannot write', async () => {
    documentRepo.findOne = vi.fn().mockResolvedValue(storedRow())
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.downloadUrl(
      principalReq({
        principal: practicePrincipal({
          authn: { method: 'assistant_bearer', grantId: 3, writeAllowed: false } as never,
        }),
      }),
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(200)
    expect(storage.presignGet).toHaveBeenCalled()
  })

  it('QVR-167-AC8 refuses confirm when the stored size is missing', async () => {
    documentRepo.findOne = vi.fn().mockResolvedValue(
      storedRow({
        status: DOCUMENT_STATUS_BY_KEY.get('pending')!.code,
        byteSize: null,
      }),
    )
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.confirm(principalReq(), res, vi.fn())
    expect(res.statusCode).toBe(409)
  })

  it('QVR-180-API-02 refuses an over-cap create before presign', async () => {
    ;(storage.presignPost as ReturnType<typeof vi.fn>).mockClear()
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.create(
      {
        principal: operatorPrincipal(),
        body: {
          hostType: 'location',
          hostSlug: 'locabcdefghijklmnopqrs1',
          documentType: 'contract',
          title: 'Huge',
          fileName: 'huge.pdf',
          contentType: 'application/pdf',
          byteSize: 100 * 1024 * 1024 + 1,
        },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(400)
    expect(storage.presignPost).not.toHaveBeenCalled()
    expect(documentRepo.save).not.toHaveBeenCalled()
  })

  it('QVR-180-API-03 audits the read before the first byte and keeps that row if the client closes', async () => {
    documentRepo.findOne = vi.fn().mockResolvedValue(storedRow())
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes({ abortAfterChunks: 1 })
    const audit = vi.fn(() => {
      expect(res.chunkCount).toBe(0)
    })
    await c.content(
      principalReq({
        audit: { log: audit },
        query: { disposition: 'inline' },
      }),
      res,
      vi.fn(),
    )
    expect(audit).toHaveBeenCalledTimes(1)
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DOCUMENT_CONTENT_READ',
        details: expect.objectContaining({ byteSize: 4, delivery: 'stream' }),
      }),
      expect.anything(),
    )
    expect(res.destroyed).toBe(true)
  })

  it('QVR-180-API-03 sends no bytes when the audit write fails', async () => {
    const body = Readable.from(Buffer.from([1, 2, 3, 4]))
    const destroy = vi.spyOn(body, 'destroy')
    ;(storage.openObjectRead as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      body,
      contentLength: 4,
    })
    documentRepo.findOne = vi.fn().mockResolvedValue(storedRow())
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.content(
      principalReq({
        audit: { log: vi.fn().mockRejectedValue(new Error('audit down')) },
      }),
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(500)
    expect(res.chunkCount).toBe(0)
    expect(res.headers['content-disposition']).toBeUndefined()
    expect(destroy).toHaveBeenCalled()
    expect(Buffer.isBuffer(res.body)).toBe(false)
  })

  it('QVR-180-API-03 sends a problem, not the file, when the source fails before a byte', async () => {
    const body = new Readable({
      read() {
        this.destroy(new Error('Early'))
      },
    })
    const destroy = vi.spyOn(body, 'destroy')
    ;(storage.openObjectRead as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      body,
      contentLength: 4,
    })
    documentRepo.findOne = vi.fn().mockResolvedValue(storedRow())
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.content(principalReq({ audit: { log: vi.fn() } }), res, vi.fn())
    expect(res.statusCode).toBe(500)
    expect(res.chunkCount).toBe(0)
    expect(res.headers['content-disposition']).toBeUndefined()
    expect(res.headersSent).toBe(false)
    expect(destroy).toHaveBeenCalled()
  })

  it('QVR-180-API-04 refuses when the object length differs from the row, before any body byte', async () => {
    const body = Readable.from(Buffer.from([1, 2, 3, 4]))
    const destroy = vi.spyOn(body, 'destroy')
    ;(storage.openObjectRead as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      body,
      contentLength: 9,
    })
    documentRepo.findOne = vi.fn().mockResolvedValue(storedRow())
    const audit = vi.fn()
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.content(principalReq({ audit: { log: audit } }), res, vi.fn())
    expect(res.statusCode).toBe(409)
    expect(res.headers['content-length']).toBeUndefined()
    expect(destroy).toHaveBeenCalled()
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DOCUMENT_CONTENT_REJECTED',
        details: expect.objectContaining({ reason: 'size' }),
      }),
      expect.anything(),
    )
  })

  it('QVR-180-API-05 destroys a short stream instead of completing it', async () => {
    ;(storage.openObjectRead as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      body: Readable.from([Buffer.from([1])]),
      contentLength: 4,
    })
    documentRepo.findOne = vi.fn().mockResolvedValue(storedRow())
    const audit = vi.fn()
    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.content(principalReq({ audit: { log: audit } }), res, vi.fn())
    expect(res.destroyed).toBe(true)
    const written = Buffer.isBuffer(res.body) ? res.body.length : 0
    expect(written).toBeLessThan(4)
    expect(audit).toHaveBeenCalledTimes(1)
    expect(audit.mock.calls[0]?.[0]).toMatchObject({
      action: 'DOCUMENT_CONTENT_READ',
      details: { byteSize: 4 },
    })
  })

  it('QVR-180-API-06 keeps four 100 MiB downloads inside a 1 MiB gap and matches the byte pattern', async () => {
    const total = 100 * 1024 * 1024
    const expected = expectedPatternDigest(total)
    documentRepo.findOne = vi.fn().mockResolvedValue(
      storedRow({
        byteSize: String(total),
        contentType: 'application/pdf',
        fileName: 'policy.pdf',
      }),
    )

    async function oneDownload() {
      const counter = { pulled: 0, written: 0, ended: false, firstBeforeEnd: false }
      const hash = createHash('sha256')
      const source = patternedSource(total, counter)
      source.on('end', () => {
        counter.ended = true
      })
      const localStorage = {
        ...storage,
        headObject: vi.fn().mockResolvedValue({
          exists: true,
          contentLength: total,
          contentType: 'application/pdf',
          versionId: 'ver-1',
          etag: '"e"',
        }),
        openObjectRead: vi.fn().mockResolvedValue({
          body: source,
          contentLength: total,
        }),
      } as unknown as DocumentStorageService
      const res = mockRes({
        discardBody: true,
        onChunk(chunk) {
          counter.written += chunk.length
          if (counter.written === chunk.length) counter.firstBeforeEnd = !counter.ended
          hash.update(chunk)
        },
      })
      const c = createDocumentController(dataSource as never, localStorage)
      await c.content(principalReq({ audit: { log: vi.fn() }, query: {} }), res, vi.fn())
      expect(counter.firstBeforeEnd).toBe(true)
      expect(counter.written).toBe(total)
      expect(hash.digest('hex')).toBe(expected)
      expect(res.statusCode).toBe(200)
    }

    await Promise.all([oneDownload(), oneDownload(), oneDownload(), oneDownload()])
  }, 120_000)
})

const PATTERN_CHUNK = 64 * 1024
const patternTile = Buffer.alloc(PATTERN_CHUNK)
for (let i = 0; i < patternTile.length; i += 1) patternTile[i] = i & 0xff

/** Stamp the chunk index so a swapped or repeated tile fails the hash. */
function stampChunk(buf: Buffer, chunkIndex: number): void {
  if (buf.length > 0) buf[0] = chunkIndex & 0xff
  if (buf.length > 1) buf[1] = (chunkIndex >>> 8) & 0xff
  if (buf.length > 2) patternTile.copy(buf, 2, 0, buf.length - 2)
}

function expectedPatternDigest(total: number): string {
  const hash = createHash('sha256')
  let offset = 0
  let chunkIndex = 0
  while (offset < total) {
    const n = Math.min(PATTERN_CHUNK, total - offset)
    const buf = Buffer.allocUnsafe(n)
    stampChunk(buf, chunkIndex)
    hash.update(buf)
    offset += n
    chunkIndex += 1
  }
  return hash.digest('hex')
}

function patternedSource(total: number, counter: { pulled: number; written: number }): Readable {
  let offset = 0
  let chunkIndex = 0
  return new Readable({
    highWaterMark: PATTERN_CHUNK,
    read() {
      if (offset >= total) {
        this.push(null)
        return
      }
      const n = Math.min(PATTERN_CHUNK, total - offset)
      if (counter.pulled + n - counter.written > 1024 * 1024) {
        this.destroy(new Error('PullAhead'))
        return
      }
      const buf = Buffer.allocUnsafe(n)
      stampChunk(buf, chunkIndex)
      offset += n
      chunkIndex += 1
      counter.pulled += n
      this.push(buf)
    },
  })
}

function principalReq(overrides: Record<string, unknown> = {}): Request {
  return {
    principal: operatorPrincipal(),
    params: { slug: 'docabcdefghijklmnopqrs12' },
    body: {},
    query: {},
    audit: { log: vi.fn() },
    ...overrides,
  } as unknown as Request
}
