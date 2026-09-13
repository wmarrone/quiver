import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../__tests__/testPrincipal'
import { createCdrVisitController } from '../cdrVisitController'

function makeRes(): { res: Response; body: { current: unknown }; status: { current: number } } {
  const body = { current: undefined as unknown }
  const status = { current: 200 }
  const res = {
    status(code: number) {
      status.current = code
      return this
    },
    type() {
      return this
    },
    json(payload: unknown) {
      body.current = payload
      return this
    },
  } as unknown as Response
  return { res, body, status }
}

function deps(getRepository: DataSource['getRepository']) {
  return {
    dataSource: { getRepository } as unknown as DataSource,
    encryptedFields: {} as never,
    platformSettings: {} as never,
  }
}

function chainQb(extra: Record<string, unknown> = {}) {
  const qb: Record<string, unknown> = { ...extra }
  const self = () => qb
  for (const method of [
    'innerJoinAndSelect',
    'innerJoin',
    'leftJoin',
    'addSelect',
    'where',
    'andWhere',
    'orderBy',
    'addOrderBy',
    'skip',
    'take',
    'clone',
  ]) {
    if (qb[method] == null) qb[method] = vi.fn(self)
  }
  if (qb.getCount == null) qb.getCount = vi.fn(async () => 0)
  if (qb.getRawAndEntities == null) {
    qb.getRawAndEntities = vi.fn(async () => ({ entities: [], raw: [] }))
  }
  return qb
}

function visitEntity() {
  return {
    slug: 'vis1',
    scheduledAt: new Date('2026-09-11T14:00:00.000Z'),
    scheduledEndAt: new Date('2026-09-11T14:30:00.000Z'),
    startedAt: null,
    endedAt: null,
    status: 'confirmed',
    ehrStatusCode: null,
    ehrOutcomeCode: null,
    ehrAppointmentTypeId: null,
    notes: 'do not leak',
    patient: {
      slug: 'pat1',
      displayFullName: 'Jane Doe',
      givenName: 'Jane',
      familyName: 'Doe',
      ehrId: '501',
    },
  }
}

describe('CDR org visit list', () => {
  it('rejects an unlisted sort column', async () => {
    const qb = chainQb({ getCount: vi.fn() })
    const c = createCdrVisitController(deps(() => ({ createQueryBuilder: () => qb }) as never))
    const { res, status } = makeRes()
    await c.list(
      {
        principal: testPrincipal({ userId: 1, orgId: 10 }),
        query: { sort: 'notes' },
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(status.current).toBe(400)
    expect(qb.getCount).not.toHaveBeenCalled()
  })

  it('rejects an invalid scheduledFrom', async () => {
    const qb = chainQb({ getCount: vi.fn() })
    const c = createCdrVisitController(deps(() => ({ createQueryBuilder: () => qb }) as never))
    const { res, status } = makeRes()
    await c.list(
      {
        principal: testPrincipal({ userId: 1, orgId: 10 }),
        query: { scheduledFrom: 'not-a-date' },
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(status.current).toBe(400)
    expect(qb.getCount).not.toHaveBeenCalled()
  })

  it('rejects an unknown status', async () => {
    const qb = chainQb({ getCount: vi.fn() })
    const c = createCdrVisitController(deps(() => ({ createQueryBuilder: () => qb }) as never))
    const { res, status } = makeRes()
    await c.list(
      {
        principal: testPrincipal({ userId: 1, orgId: 10 }),
        query: { status: 'maybe' },
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(status.current).toBe(400)
    expect(qb.getCount).not.toHaveBeenCalled()
  })

  it('applies scheduledFrom as >= and defaults order to ASC', async () => {
    const qb = chainQb({
      getCount: vi.fn(async () => 0),
      getRawAndEntities: vi.fn(async () => ({ entities: [], raw: [] })),
    })
    const c = createCdrVisitController(deps(() => ({ createQueryBuilder: () => qb }) as never))
    const { res } = makeRes()
    await c.list(
      {
        principal: testPrincipal({ userId: 1, orgId: 10 }),
        query: { scheduledFrom: '2026-09-10T05:00:00.000Z' },
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    const andWheres = (qb.andWhere as ReturnType<typeof vi.fn>).mock.calls
    expect(andWheres.some((c) => String(c[0]).includes('scheduledAt >='))).toBe(true)
    expect(andWheres.some((c) => String(c[0]).includes('scheduledAt IS NOT NULL'))).toBe(true)
    expect(qb.orderBy).toHaveBeenCalledWith('visit.scheduledAt', 'ASC')
  })

  it('omits notes from items', async () => {
    const entity = visitEntity()
    const qb = chainQb({
      getCount: vi.fn(async () => 1),
      getRawAndEntities: vi.fn(async () => ({ entities: [entity], raw: [{}] })),
    })
    const c = createCdrVisitController(deps(() => ({ createQueryBuilder: () => qb }) as never))
    const { res, body } = makeRes()
    await c.list(
      {
        principal: testPrincipal({ userId: 1, orgId: 10, canAccessPhi: true }),
        query: {},
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    const payload = body.current as { items: Array<Record<string, unknown>> }
    expect(payload.items).toHaveLength(1)
    expect(payload.items[0]?.slug).toBe('vis1')
    expect(payload.items[0]?.notes).toBeUndefined()
    expect(payload.items[0]?.latestCapture).toBeUndefined()
    expect((payload.items[0]?.patient as { slug: string }).slug).toBe('pat1')
  })
})
