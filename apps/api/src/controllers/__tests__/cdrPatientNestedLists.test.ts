import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../__tests__/testPrincipal'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientDevice } from '../../entities/CdrPatientDevice'
import { CdrVisit } from '../../entities/CdrVisit'
import { createCdrPatientController } from '../cdrPatientController'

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

type VisitRow = {
  slug: string
  scheduledAt: Date
  scheduledEndAt: Date | null
  startedAt: Date | null
  endedAt: Date | null
  status: string
  ehrStatusCode: string | null
  ehrOutcomeCode: string | null
  locationId: number | null
  providerEhrUserId: number | null
  appointmentTypeId: number | null
  ehrAppointmentTypeId: string | null
  notes: string | null
  sourceCaptureId: string
}

function visitRow(slug: string, scheduledAt: string, notes: string | null = null): VisitRow {
  return {
    slug,
    scheduledAt: new Date(scheduledAt),
    scheduledEndAt: null,
    startedAt: null,
    endedAt: null,
    status: 'completed',
    ehrStatusCode: null,
    ehrOutcomeCode: null,
    locationId: null,
    providerEhrUserId: null,
    appointmentTypeId: null,
    ehrAppointmentTypeId: null,
    notes,
    sourceCaptureId: '1',
  }
}

type QbState = {
  wheres: unknown[][]
  order: Array<[string, string]>
  skip: number
  take: number
}

function makeRecordingVisitQb(allRows: VisitRow[]) {
  function create(state: QbState) {
    const qb: Record<string, unknown> = {}
    qb.where = vi.fn(() => qb)
    qb.leftJoinAndSelect = vi.fn(() => qb)
    qb.andWhere = vi.fn((...args: unknown[]) => {
      state.wheres.push(args)
      return qb
    })
    qb.orderBy = vi.fn((col: string, dir: string) => {
      state.order = [[col, dir]]
      return qb
    })
    qb.addOrderBy = vi.fn((col: string, dir: string) => {
      state.order.push([col, dir])
      return qb
    })
    qb.skip = vi.fn((n: number) => {
      state.skip = n
      return qb
    })
    qb.take = vi.fn((n: number) => {
      state.take = n
      return qb
    })
    qb.clone = vi.fn(() =>
      create({
        wheres: [...state.wheres],
        order: [...state.order],
        skip: 0,
        take: 25,
      }),
    )
    qb.getCount = vi.fn(async () => allRows.length)
    qb.getMany = vi.fn(async () => {
      const ordered = [...allRows].sort((a, b) => {
        for (const [col, dir] of state.order) {
          if (!col.endsWith('scheduledAt')) continue
          const cmp = a.scheduledAt.getTime() - b.scheduledAt.getTime()
          return dir === 'DESC' ? -cmp : cmp
        }
        return 0
      })
      return ordered.slice(state.skip, state.skip + state.take)
    })
    return qb
  }
  return create({ wheres: [], order: [], skip: 0, take: 25 })
}

function nestedRepos(opts: {
  patient: { id: number; slug: string; orgId: number } | null
  visitQb?: Record<string, unknown>
  deviceQb?: Record<string, unknown>
}) {
  const findOne = vi.fn(async ({ where }: { where: { slug: string; orgId: number } }) => {
    if (opts.patient == null) return null
    if (where.slug !== opts.patient.slug || where.orgId !== opts.patient.orgId) return null
    return opts.patient
  })
  const getRepository = vi.fn((entity: { name?: string }) => {
    const name = typeof entity === 'function' ? entity.name : String(entity)
    if (name === CdrPatient.name) return { findOne }
    if (name === CdrVisit.name) return { createQueryBuilder: () => opts.visitQb }
    if (name === CdrPatientDevice.name) return { createQueryBuilder: () => opts.deviceQb }
    return { findBy: async () => [] }
  })
  return { getRepository: getRepository as unknown as DataSource['getRepository'], findOne }
}

describe('CDR patient nested lists', () => {
  const patient = { id: 7, slug: 'pat1', orgId: 10 }

  it('does not query when principal is missing', async () => {
    const { getRepository, findOne } = nestedRepos({ patient, visitQb: {} })
    const c = createCdrPatientController(deps(getRepository))
    const { res } = makeRes()
    await c.listVisits(
      { principal: undefined, params: { slug: 'pat1' }, query: {} } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(findOne).not.toHaveBeenCalled()
  })

  it('returns 404 when the patient is in another org', async () => {
    const { getRepository } = nestedRepos({ patient, visitQb: makeRecordingVisitQb([]) })
    const c = createCdrPatientController(deps(getRepository))
    const { res, status } = makeRes()
    await c.listVisits(
      {
        principal: testPrincipal({ userId: 1, orgId: 99 }),
        params: { slug: 'pat1' },
        query: {},
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(status.current).toBe(404)
  })

  it('returns 404 when the patient slug does not exist', async () => {
    const { getRepository } = nestedRepos({ patient: null })
    const c = createCdrPatientController(deps(getRepository))
    const { res, status } = makeRes()
    await c.listVisits(
      {
        principal: testPrincipal({ userId: 1, orgId: 10 }),
        params: { slug: 'nope' },
        query: {},
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(status.current).toBe(404)
  })

  it('rejects an unlisted visit sort column', async () => {
    const visitQb = makeRecordingVisitQb([])
    const { getRepository } = nestedRepos({ patient, visitQb })
    const c = createCdrPatientController(deps(getRepository))
    const { res, status } = makeRes()
    await c.listVisits(
      {
        principal: testPrincipal({ userId: 1, orgId: 10 }),
        params: { slug: 'pat1' },
        query: { sort: 'notes' },
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(status.current).toBe(400)
    expect(visitQb.getMany).not.toHaveBeenCalled()
  })

  it('pages visits for that patient and COUNTs via clone', async () => {
    const visits = [
      visitRow('vis1', '2026-01-01T00:00:00.000Z'),
      visitRow('vis2', '2026-02-01T00:00:00.000Z'),
    ]
    const visitQb = makeRecordingVisitQb(visits)
    const { getRepository, findOne } = nestedRepos({ patient, visitQb })
    const c = createCdrPatientController(deps(getRepository))
    const { res, body } = makeRes()
    await c.listVisits(
      {
        principal: testPrincipal({ userId: 1, orgId: 10 }),
        params: { slug: 'pat1' },
        query: { page: '1', limit: '1', sort: 'scheduledAt', order: 'ASC' },
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(findOne).toHaveBeenCalledWith({ where: { slug: 'pat1', orgId: 10 } })
    expect(visitQb.clone).toHaveBeenCalled()
    const cloned = (visitQb.clone as ReturnType<typeof vi.fn>).mock.results[0]?.value as {
      getCount: ReturnType<typeof vi.fn>
    }
    expect(cloned.getCount).toHaveBeenCalled()
    expect(visitQb.getCount).not.toHaveBeenCalled()
    const payload = body.current as {
      items: Array<{ slug: string }>
      total: number
      page: number
      pageSize: number
    }
    expect(payload.total).toBe(2)
    expect(payload.pageSize).toBe(1)
    expect(payload.items).toHaveLength(1)
    expect(payload.items[0]?.slug).toBe('vis1')
  })

  it('redacts visit notes when canAccessPhi is false', async () => {
    const visitQb = makeRecordingVisitQb([
      visitRow('vis1', '2026-01-01T00:00:00.000Z', 'clinical note'),
    ])
    const { getRepository } = nestedRepos({ patient, visitQb })
    const c = createCdrPatientController(deps(getRepository))
    const { res, body } = makeRes()
    await c.listVisits(
      {
        principal: testPrincipal({ userId: 1, orgId: 10, canAccessPhi: false }),
        params: { slug: 'pat1' },
        query: {},
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    const payload = body.current as { items: Array<{ notes: string | null }> }
    expect(payload.items[0]?.notes).toBeNull()
  })

  it('returns 404 for devices when the patient is in another org', async () => {
    const deviceQb = makeRecordingVisitQb([])
    const { getRepository } = nestedRepos({ patient, deviceQb })
    const c = createCdrPatientController(deps(getRepository))
    const { res, status } = makeRes()
    await c.listDevices(
      {
        principal: testPrincipal({ userId: 1, orgId: 99 }),
        params: { slug: 'pat1' },
        query: {},
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(status.current).toBe(404)
  })

  it('rejects an unlisted device sort column', async () => {
    const deviceQb = makeRecordingVisitQb([])
    const { getRepository } = nestedRepos({ patient, deviceQb })
    const c = createCdrPatientController(deps(getRepository))
    const { res, status } = makeRes()
    await c.listDevices(
      {
        principal: testPrincipal({ userId: 1, orgId: 10 }),
        params: { slug: 'pat1' },
        query: { sort: 'serialNumber' },
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(status.current).toBe(400)
    expect(deviceQb.getMany).not.toHaveBeenCalled()
  })

  it('omits serial, model, discardedAt, invoice/line slugs, and flags when canAccessPhi is false', async () => {
    const deviceQb = makeRecordingVisitQb([
      {
        slug: 'dev1',
        model: 'Starkey',
        serialNumber: '241757767',
        ear: 2,
        typeCode: 'hear',
        subtypeCode: 'dome',
        observedAt: new Date('2024-06-01T12:00:00.000Z'),
        hasSale: true,
        isInUse: true,
        isActive: false,
        discardedAt: new Date('2026-09-01T00:00:00.000Z'),
        sourceCaptureId: null,
        invoice: { slug: 'inv1' },
        lineItem: { slug: 'line1' },
      } as never,
    ])
    const { getRepository } = nestedRepos({ patient, deviceQb })
    const c = createCdrPatientController(deps(getRepository))
    const { res, body } = makeRes()
    await c.listDevices(
      {
        principal: testPrincipal({ userId: 1, orgId: 10, canAccessPhi: false }),
        params: { slug: 'pat1' },
        query: {},
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    const item = (body.current as { items: Record<string, unknown>[] }).items[0]
    expect(item).toMatchObject({
      slug: 'dev1',
      ear: 2,
      typeCode: 'hear',
      subtypeCode: 'dome',
    })
    expect(item).not.toHaveProperty('serialNumber')
    expect(item).not.toHaveProperty('model')
    expect(item).not.toHaveProperty('discardedAt')
    expect(item).not.toHaveProperty('invoiceSlug')
    expect(item).not.toHaveProperty('lineItemSlug')
    expect(item).not.toHaveProperty('hasSale')
    expect(item).not.toHaveProperty('isInUse')
    expect(item).not.toHaveProperty('isActive')
  })
})
