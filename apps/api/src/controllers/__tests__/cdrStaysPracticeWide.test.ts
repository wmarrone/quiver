import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../__tests__/testPrincipal'
import { createCdrInvoiceController } from '../cdrInvoiceController'
import { createCdrPatientController } from '../cdrPatientController'
import { createCdrVisitController } from '../cdrVisitController'

function chainQb() {
  const qb: Record<string, unknown> = {}
  const self = () => qb
  for (const method of [
    'where',
    'andWhere',
    'orderBy',
    'addOrderBy',
    'take',
    'skip',
    'clone',
    'select',
    'groupBy',
    'innerJoinAndSelect',
    'leftJoin',
    'addSelect',
  ]) {
    qb[method] = vi.fn(self)
  }
  qb.getMany = vi.fn(async () => [])
  qb.getCount = vi.fn(async () => 0)
  qb.getRawMany = vi.fn(async () => [])
  qb.getRawAndEntities = vi.fn(async () => ({ entities: [], raw: [] }))
  return qb
}

function makeRes(): Response {
  return {
    status() {
      return this
    },
    type() {
      return this
    },
    json() {
      return this
    },
  } as unknown as Response
}

const unitPrincipal = testPrincipal({
  userId: 1,
  orgId: 10,
  effectiveOrgId: 10,
  nonclinicalScope: {
    kind: 'units',
    operatingUnitIds: [1],
    operatingUnitSlugs: ['waterloo'],
    locationIds: [101],
  },
})

describe('CDR lists stay practice-wide', () => {
  it('patient list filters by org only, ignoring unit grants', async () => {
    const qb = chainQb()
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => qb }),
    } as unknown as DataSource
    const c = createCdrPatientController({
      dataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })
    await c.list(
      { principal: unitPrincipal, query: {}, audit: undefined } as unknown as Request,
      makeRes(),
      vi.fn(),
    )
    expect(qb.where).toHaveBeenCalledWith('patient.orgId = :orgId', { orgId: 10 })
    const andWheres = (qb.andWhere as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]))
    expect(andWheres.some((s) => s.toLowerCase().includes('location'))).toBe(false)
  })

  it('invoice list filters by org only, ignoring unit grants', async () => {
    const qb = chainQb()
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => qb }),
    } as unknown as DataSource
    const c = createCdrInvoiceController({
      dataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })
    await c.listInvoices(
      { principal: unitPrincipal, query: {}, audit: undefined } as unknown as Request,
      makeRes(),
      vi.fn(),
    )
    expect(qb.where).toHaveBeenCalledWith('invoice.orgId = :orgId', { orgId: 10 })
    const andWheres = (qb.andWhere as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]))
    expect(andWheres.some((s) => /location_id IN/i.test(s))).toBe(false)
  })

  it('visit list filters by org only, ignoring unit grants', async () => {
    const qb = chainQb()
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => qb }),
    } as unknown as DataSource
    const c = createCdrVisitController({
      dataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })
    await c.list(
      { principal: unitPrincipal, query: {}, audit: undefined } as unknown as Request,
      makeRes(),
      vi.fn(),
    )
    expect(qb.where).toHaveBeenCalledWith('visit.orgId = :orgId', { orgId: 10 })
    const andWheres = (qb.andWhere as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]))
    expect(andWheres.some((s) => /location_id IN/i.test(s))).toBe(false)
  })
})
