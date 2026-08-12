import type { Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DOCUMENT_HOST_TYPE_BY_KEY,
  DOCUMENT_STATUS_BY_KEY,
  DOCUMENT_TYPE_BY_KEY,
  PLATFORM_ORG_TYPE_CODE,
} from '@quiver/types'
import { createDocumentController } from '../../controllers/documentController'
import type { DocumentStorageService } from '../../services/documents/DocumentStorageService'
import type { Principal } from '../../types/principal'

vi.mock('../../services/operational/resolveOpsScope', () => ({
  resolveOpsScope: vi.fn(),
  resolveOpsScopeOrgIds: vi.fn(async () => [1, 10]),
}))

import { resolveOpsScope } from '../../services/operational/resolveOpsScope'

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
    getExpiresInSeconds: () => 900,
    presignPut: vi.fn().mockResolvedValue('https://s3.example/put'),
    presignGet: vi.fn().mockResolvedValue('https://s3.example/get'),
    getObjectBytes: vi.fn().mockResolvedValue({
      bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
      contentType: 'application/pdf',
      contentLength: 4,
    }),
    headObject: vi.fn().mockResolvedValue({
      exists: true,
      contentLength: 1024,
      contentType: 'application/pdf',
    }),
  } as unknown as DocumentStorageService

  let orgRepo: RepoFns
  let locationRepo: RepoFns
  let documentRepo: RepoFns
  let dataSource: { getRepository: ReturnType<typeof vi.fn> }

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
    dataSource = {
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

  it('create returns pending document + uploadUrl for a valid location host (operator)', async () => {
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
    const body = res.body as { document: { status: string; title: string }; uploadUrl: string }
    expect(body.uploadUrl).toBe('https://s3.example/put')
    expect(body.document.status).toBe('pending')
    expect(body.document.title).toBe('Lease PDF')
    expect(storage.presignPut).toHaveBeenCalled()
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
      byteSize: '1024',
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
    expect(body.byteSize).toBe(1024)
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
      uploadedByUserId: null,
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
      uploadedByUserId: null,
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
    ;(resolveOpsScope as ReturnType<typeof vi.fn>).mockResolvedValue({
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
    ;(resolveOpsScope as ReturnType<typeof vi.fn>).mockResolvedValue({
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

  it('downloadUrl defaults to attachment disposition', async () => {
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
      byteSize: '1024',
      storageKey: 'org/practice/contract/location/loc/doc__lease.pdf',
      status: DOCUMENT_STATUS_BY_KEY.get('stored')!.code,
      uploadedByUserId: 10,
      notes: null,
      deactivatedAt: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    })

    const c = createDocumentController(dataSource as never, storage)
    const res = mockRes()
    await c.downloadUrl(
      {
        principal: operatorPrincipal(),
        params: { slug: 'docabcdefghijklmnopqrs12' },
        query: {},
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )

    expect(res.statusCode).toBe(200)
    expect(res.body).toMatchObject({
      downloadUrl: 'https://s3.example/get',
      fileName: 'lease.pdf',
      contentType: 'application/pdf',
    })
    expect(storage.presignGet).toHaveBeenCalledWith(
      'org/practice/contract/location/loc/doc__lease.pdf',
      'lease.pdf',
      { disposition: 'attachment', contentType: 'application/pdf' },
    )
  })

  it('downloadUrl with disposition=inline presigns for browser viewing', async () => {
    documentRepo.findOne = vi.fn().mockResolvedValue({
      id: 7,
      slug: 'docabcdefghijklmnopqrs12',
      orgId: 5,
      hostType: DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code,
      hostId: 20,
      documentType: DOCUMENT_TYPE_BY_KEY.get('photo')!.code,
      title: 'Floor plan',
      fileName: 'floor.png',
      contentType: 'image/png',
      byteSize: '2048',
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
    await c.downloadUrl(
      {
        principal: operatorPrincipal(),
        params: { slug: 'docabcdefghijklmnopqrs12' },
        query: { disposition: 'inline' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )

    expect(res.statusCode).toBe(200)
    expect(storage.presignGet).toHaveBeenCalledWith('k', 'floor.png', {
      disposition: 'inline',
      contentType: 'image/png',
    })
  })

  it('downloadUrl rejects inline for Word documents', async () => {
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
    await c.downloadUrl(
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
    expect(storage.presignGet).not.toHaveBeenCalled()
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

    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('application/pdf')
    expect(res.headers['content-disposition']).toBe('inline; filename="lease.pdf"')
    expect(res.headers['cache-control']).toBe('private, no-store')
    expect(Buffer.isBuffer(res.body)).toBe(true)
    expect(storage.getObjectBytes).toHaveBeenCalledWith(
      'org/practice/contract/location/loc/doc__lease.pdf',
    )
    expect(storage.presignGet).not.toHaveBeenCalled()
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
})
