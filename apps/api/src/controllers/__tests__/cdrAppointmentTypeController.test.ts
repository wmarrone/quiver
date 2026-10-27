import type { NextFunction, Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../__tests__/testPrincipal'
import { createCdrAppointmentTypeController } from '../cdrAppointmentTypeController'

const mocks = vi.hoisted(() => ({
  listForOrg: vi.fn(),
  findActiveForOrg: vi.fn(),
  applyMapping: vi.fn(),
  requireAuditLog: vi.fn(),
}))

vi.mock('../../services/cdr/cdrAppointmentTypeMappingService', () => ({
  createCdrAppointmentTypeMappingService: () => ({
    listForOrg: mocks.listForOrg,
    findActiveForOrg: mocks.findActiveForOrg,
    applyMapping: mocks.applyMapping,
  }),
}))

vi.mock('../../services/audit/requireAuditLog', () => ({
  requireAuditLog: mocks.requireAuditLog,
}))

function response(): Response & { statusCode?: number; body?: unknown } {
  const res = {
    statusCode: undefined as number | undefined,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code
      return this
    },
    type() {
      return this
    },
    json(body: unknown) {
      this.body = body
      return this
    },
  }
  return res as unknown as Response & { statusCode?: number; body?: unknown }
}

const next: NextFunction = () => {}

const session = testPrincipal({ userId: 1, orgId: 4 })

describe('cdr appointment type controller', () => {
  const controller = createCdrAppointmentTypeController({} as never)

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.listForOrg.mockResolvedValue({ types: [], mappedCount: 0, totalCount: 0 })
    mocks.findActiveForOrg.mockResolvedValue({ id: 9, slug: 'typeslugtypeslugtypeslug' })
    mocks.applyMapping.mockResolvedValue({ slug: 'typeslugtypeslugtypeslug' })
    mocks.requireAuditLog.mockResolvedValue(undefined)
  })

  it('lists mappings for the effective org and ignores a missing principal', async () => {
    const listed = response()
    await controller.listMappings({ principal: session } as unknown as Request, listed, next)
    expect(mocks.listForOrg).toHaveBeenCalledWith(4)
    expect(listed.body).toMatchObject({ totalCount: 0 })

    const missing = response()
    await controller.listMappings({} as unknown as Request, missing, next)
    await controller.patchMapping({} as unknown as Request, missing, next)
    expect(missing.statusCode).toBeUndefined()
  })

  it('refuses a narrow scope, a bad slug, a bad body, and a missing type before the save', async () => {
    const units = response()
    await controller.patchMapping(
      {
        principal: testPrincipal({
          userId: 1,
          orgId: 4,
          nonclinicalScope: { kind: 'none' },
        }),
        params: { slug: 'typeslugtypeslugtypeslug' },
        body: { quiverAppointmentTypeKey: 'testing' },
      } as unknown as Request,
      units,
      next,
    )
    expect(units.statusCode).toBe(403)

    const slug = response()
    await controller.patchMapping(
      { principal: session, params: { slug: 'has space' }, body: {} } as unknown as Request,
      slug,
      next,
    )
    expect(slug.statusCode).toBe(400)

    const body = response()
    await controller.patchMapping(
      {
        principal: session,
        params: { slug: 'typeslugtypeslugtypeslug' },
        body: {},
      } as unknown as Request,
      body,
      next,
    )
    expect(body.statusCode).toBe(400)

    mocks.findActiveForOrg.mockResolvedValueOnce(null)
    const missing = response()
    await controller.patchMapping(
      {
        principal: session,
        params: { slug: 'typeslugtypeslugtypeslug' },
        body: { quiverAppointmentTypeKey: 'testing' },
      } as unknown as Request,
      missing,
      next,
    )
    expect(missing.statusCode).toBe(404)
    expect(mocks.requireAuditLog).not.toHaveBeenCalled()
  })

  it('returns 500 when the audit insert throws and does not rethrow a non-error', async () => {
    mocks.requireAuditLog.mockRejectedValueOnce(new Error('down'))
    const failed = response()
    await controller.patchMapping(
      {
        principal: session,
        params: { slug: 'typeslugtypeslugtypeslug' },
        body: { quiverAppointmentTypeKey: 'testing', payerChannel: 'tpa' },
      } as unknown as Request,
      failed,
      next,
    )
    expect(failed.statusCode).toBe(500)
    expect(mocks.applyMapping).not.toHaveBeenCalled()

    mocks.requireAuditLog.mockRejectedValueOnce('down')
    const nonError = response()
    await controller.patchMapping(
      {
        principal: session,
        params: { slug: 'typeslugtypeslugtypeslug' },
        body: { quiverAppointmentTypeKey: 'testing' },
      } as unknown as Request,
      nonError,
      next,
    )
    expect(nonError.statusCode).toBe(500)
    expect(mocks.applyMapping).not.toHaveBeenCalled()
  })

  it('saves only after the audit row is written', async () => {
    const res = response()
    await controller.patchMapping(
      {
        principal: session,
        params: { slug: 'typeslugtypeslugtypeslug' },
        body: { quiverAppointmentTypeKey: 'testing' },
      } as unknown as Request,
      res,
      next,
    )
    expect(mocks.requireAuditLog).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ resourceId: 9 }),
      session,
    )
    expect(mocks.applyMapping).toHaveBeenCalledOnce()
    expect(res.body).toMatchObject({ slug: 'typeslugtypeslugtypeslug' })
  })
})
