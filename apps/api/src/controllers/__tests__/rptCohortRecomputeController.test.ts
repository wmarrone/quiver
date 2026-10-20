import type { NextFunction, Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuditUnavailableError } from '../../services/audit/requireAuditLog'
import { testPrincipal } from '../../__tests__/testPrincipal'
import { createRptCohortRecomputeController } from '../rptCohortRecomputeController'

const mocks = vi.hoisted(() => {
  class CohortRecomputeConflictError extends Error {
    constructor() {
      super('conflict')
      this.name = 'CohortRecomputeConflictError'
    }
  }
  return {
    CohortRecomputeConflictError,
    startCohortRecompute: vi.fn(),
    readCohortRecomputeStatus: vi.fn(),
    resolveRecomputeMonths: vi.fn(),
  }
})

vi.mock('../../services/rpt/startCohortRecompute', () => ({
  CohortRecomputeConflictError: mocks.CohortRecomputeConflictError,
  startCohortRecompute: mocks.startCohortRecompute,
}))

vi.mock('../../services/rpt/cohortRecomputeStatus', () => ({
  readCohortRecomputeStatus: mocks.readCohortRecomputeStatus,
}))

vi.mock('../../services/rpt/rptPatientCohortsService', () => ({
  createRptPatientCohortsService: () => ({
    resolveRecomputeMonths: mocks.resolveRecomputeMonths,
  }),
  compareCalendarMonths: (
    left: { year: number; month: number },
    right: { year: number; month: number },
  ) => left.year * 12 + left.month - (right.year * 12 + right.month),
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

describe('rpt cohort recompute controller', () => {
  const controller = createRptCohortRecomputeController({} as never)

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resolveRecomputeMonths.mockResolvedValue({
      from: { year: 2026, month: 1 },
      to: { year: 2026, month: 2 },
    })
    mocks.startCohortRecompute.mockResolvedValue({ slug: 'a'.repeat(24) })
    mocks.readCohortRecomputeStatus.mockResolvedValue({
      slug: 'a'.repeat(24),
      status: 'pending',
      outcome: null,
      monthsVisited: null,
      rowsDeleted: null,
      rowsInserted: null,
    })
  })

  it('does nothing when the request has no principal', async () => {
    const res = response()
    await controller.start({ body: {} } as unknown as Request, res, next)
    await controller.status({ params: {} } as unknown as Request, res, next)
    expect(res.statusCode).toBeUndefined()
  })

  it('rejects a non-session caller and a narrow scope before any write', async () => {
    const bearer = response()
    await controller.start(
      {
        body: {},
        principal: testPrincipal({
          userId: 1,
          orgId: 4,
          authn: {
            method: 'assistant_bearer',
            grantId: 1,
            grantSlug: 'g',
            oauthClientId: 'c',
            via: 'direct',
          },
        }),
      } as unknown as Request,
      bearer,
      next,
    )
    expect(bearer.statusCode).toBe(403)

    const units = response()
    await controller.start(
      {
        body: {},
        principal: testPrincipal({
          userId: 1,
          orgId: 4,
          nonclinicalScope: {
            kind: 'units',
            operatingUnitIds: [1],
            operatingUnitSlugs: ['ou'],
            locationIds: [],
          },
        }),
      } as unknown as Request,
      units,
      next,
    )
    expect(units.statusCode).toBe(403)
    expect(mocks.startCohortRecompute).not.toHaveBeenCalled()
  })

  it('returns 400 for a bad body, a month that is not a month, and a reversed range', async () => {
    const extra = response()
    await controller.start(
      { body: { extra: true }, principal: session } as unknown as Request,
      extra,
      next,
    )
    expect(extra.statusCode).toBe(400)

    const month = response()
    await controller.start(
      { body: { from: '2026-13' }, principal: session } as unknown as Request,
      month,
      next,
    )
    expect(month.statusCode).toBe(400)

    mocks.resolveRecomputeMonths.mockResolvedValue({
      from: { year: 2026, month: 5 },
      to: { year: 2026, month: 1 },
    })
    const reversed = response()
    await controller.start({ body: {}, principal: session } as unknown as Request, reversed, next)
    expect(reversed.statusCode).toBe(400)
    expect(mocks.startCohortRecompute).not.toHaveBeenCalled()
  })

  it('maps conflict, a missing audit writer, and an unexpected error', async () => {
    mocks.startCohortRecompute.mockRejectedValueOnce(new mocks.CohortRecomputeConflictError())
    const conflict = response()
    await controller.start({ body: {}, principal: session } as unknown as Request, conflict, next)
    expect(conflict.statusCode).toBe(409)

    mocks.startCohortRecompute.mockRejectedValueOnce(new AuditUnavailableError())
    const audit = response()
    await controller.start({ body: {}, principal: session } as unknown as Request, audit, next)
    expect(audit.statusCode).toBe(500)

    mocks.startCohortRecompute.mockRejectedValueOnce(new Error('boom'))
    const unexpected = response()
    await controller.start({ body: {}, principal: session } as unknown as Request, unexpected, next)
    expect(unexpected.statusCode).toBe(500)
  })

  it('returns 404 for a missing or unknown status slug and 200 for a known one', async () => {
    const missing = response()
    await controller.status({ params: {}, principal: session } as unknown as Request, missing, next)
    expect(missing.statusCode).toBe(400)

    mocks.readCohortRecomputeStatus.mockResolvedValueOnce(null)
    const unknown = response()
    await controller.status(
      { params: { slug: 'a'.repeat(24) }, principal: session } as unknown as Request,
      unknown,
      next,
    )
    expect(unknown.statusCode).toBe(404)

    const known = response()
    await controller.status(
      { params: { slug: 'a'.repeat(24) }, principal: session } as unknown as Request,
      known,
      next,
    )
    expect(known.statusCode).toBeUndefined()
    expect(known.body).toMatchObject({ status: 'pending' })
  })
})
