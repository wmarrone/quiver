import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../__tests__/testPrincipal'
import { createCdrInvoiceController } from '../cdrInvoiceController'
import { createCdrPatientController } from '../cdrPatientController'
import { createCdrPaymentController } from '../cdrPaymentController'

function patientRow(slug: string, familyName: string, ehrId = slug) {
  return {
    slug,
    givenName: 'Pat',
    familyName,
    displayFullName: `Pat ${familyName}`,
    dateOfBirth: '1980-01-01',
    ehrId,
    ehrUpdatedAt: null,
    deactivatedAt: null,
  }
}

type PatientRow = ReturnType<typeof patientRow>
type QbState = {
  wheres: unknown[][]
  order: Array<[string, string]>
  skip: number
  take: number
}

function applySearch(rows: PatientRow[], wheres: unknown[][]): PatientRow[] {
  const qCall = wheres.find((args) => {
    const params = args[1]
    return params != null && typeof params === 'object' && 'q' in params
  })
  if (qCall == null) return rows
  const params = qCall[1] as { q: string }
  const needle = params.q.replace(/%/g, '').toLowerCase()
  if (needle.length === 0) return rows
  return rows.filter((r) =>
    [r.familyName, r.givenName, r.displayFullName, r.ehrId].some((v) =>
      String(v).toLowerCase().includes(needle),
    ),
  )
}

function applyOrder(rows: PatientRow[], order: Array<[string, string]>): PatientRow[] {
  if (order.length === 0) return rows
  return [...rows].sort((a, b) => {
    for (const [col, dir] of order) {
      const key = col.split('.').pop() as keyof PatientRow
      const av = a[key]
      const bv = b[key]
      if (av === bv) continue
      const cmp = av == null ? -1 : bv == null ? 1 : av < bv ? -1 : av > bv ? 1 : 0
      return dir === 'DESC' ? -cmp : cmp
    }
    return 0
  })
}

function makeRecordingPatientQb(allRows: PatientRow[]) {
  function create(state: QbState) {
    const qb: Record<string, unknown> = {}
    qb.where = vi.fn((...args: unknown[]) => {
      state.wheres.push(args)
      return qb
    })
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
    qb.getCount = vi.fn(async () => applySearch(allRows, state.wheres).length)
    qb.getMany = vi.fn(async () => {
      const filtered = applySearch(allRows, state.wheres)
      const ordered = applyOrder(filtered, state.order)
      return ordered.slice(state.skip, state.skip + state.take)
    })
    return qb
  }
  return create({ wheres: [], order: [], skip: 0, take: 25 })
}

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
  return qb
}

describe('CDR patient offset list', () => {
  const rows = [
    patientRow('pata', 'Able', 'e-3'),
    patientRow('patb', 'Baker', 'e-1'),
    patientRow('patc', 'Cain', 'e-2'),
  ]

  it('walking every page yields each row once in familyName order', async () => {
    const qb = makeRecordingPatientQb(rows)
    const c = createCdrPatientController(deps(() => ({ createQueryBuilder: () => qb }) as never))
    const seen: string[] = []
    for (const page of [1, 2, 3]) {
      const { res, body } = makeRes()
      await c.list(
        {
          principal: testPrincipal({ userId: 1, orgId: 10 }),
          query: { page: String(page), limit: '1' },
          audit: undefined,
        } as unknown as Request,
        res,
        vi.fn(),
      )
      const payload = body.current as {
        items: Array<{ slug: string; familyName: string }>
        page: number
        pageSize: number
        total: number
      }
      expect(payload.total).toBe(3)
      expect(payload.pageSize).toBe(1)
      expect(payload.page).toBe(page)
      expect(payload.items).toHaveLength(1)
      seen.push(payload.items[0]!.slug)
    }
    expect(seen).toEqual(['pata', 'patb', 'patc'])
  })

  it('allowed ehrId sort changes row order', async () => {
    const qb = makeRecordingPatientQb(rows)
    const c = createCdrPatientController(deps(() => ({ createQueryBuilder: () => qb }) as never))
    const { res, body } = makeRes()
    await c.list(
      {
        principal: testPrincipal({ userId: 1, orgId: 10 }),
        query: { sort: 'ehrId', order: 'ASC', limit: '100' },
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    const payload = body.current as { items: Array<{ ehrId: string }> }
    expect(payload.items.map((r) => r.ehrId)).toEqual(['e-1', 'e-2', 'e-3'])
    expect(qb.orderBy).toHaveBeenCalledWith('patient.ehrId', 'ASC')
  })

  it('COUNT uses a clone of the filtered QueryBuilder so total matches the row set', async () => {
    const qb = makeRecordingPatientQb(rows)
    const c = createCdrPatientController(deps(() => ({ createQueryBuilder: () => qb }) as never))
    const { res, body } = makeRes()
    await c.list(
      {
        principal: testPrincipal({ userId: 1, orgId: 10 }),
        query: { q: 'Ab', limit: '100' },
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    const payload = body.current as { items: Array<{ familyName: string }>; total: number }
    expect(qb.clone).toHaveBeenCalled()
    const cloned = (qb.clone as ReturnType<typeof vi.fn>).mock.results[0]?.value as {
      getCount: ReturnType<typeof vi.fn>
    }
    expect(cloned.getCount).toHaveBeenCalled()
    expect(qb.getCount).not.toHaveBeenCalled()
    expect(payload.total).toBe(1)
    expect(payload.items).toHaveLength(1)
    expect(payload.items[0]?.familyName).toBe('Able')
  })

  it('page past the end returns empty items with a real total', async () => {
    const qb = makeRecordingPatientQb(rows)
    const c = createCdrPatientController(deps(() => ({ createQueryBuilder: () => qb }) as never))
    const { res, body, status } = makeRes()
    await c.list(
      {
        principal: testPrincipal({ userId: 1, orgId: 10 }),
        query: { page: '99', limit: '25' },
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(status.current).toBe(200)
    expect(body.current).toMatchObject({ items: [], page: 99, pageSize: 25, total: 3 })
  })

  it('rejects an unlisted sort column', async () => {
    const qb = makeRecordingPatientQb(rows)
    const c = createCdrPatientController(deps(() => ({ createQueryBuilder: () => qb }) as never))
    const { res, status } = makeRes()
    await c.list(
      {
        principal: testPrincipal({ userId: 1, orgId: 10 }),
        query: { sort: 'dateOfBirth' },
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(status.current).toBe(400)
    expect(qb.getMany).not.toHaveBeenCalled()
  })
})

describe('CDR invoice offset list', () => {
  it('redacts patient identity when canAccessPhi is false', async () => {
    const invoice = {
      id: 'inv-id',
      slug: 'inv1',
      ehrId: '9001',
      issuedAt: new Date('2026-05-11T00:00:00.000Z'),
      status: 'completed',
      totalAmountCents: '11500',
      currency: 'USD',
      clinicName: 'Springfield',
      staffName: 'Staff',
      paymentSource: null,
      paymentSourceName: null,
      managedCarePlan: null,
      insurancePolicy: null,
      patient: {
        slug: 'pat1',
        displayFullName: 'Jane Doe',
        givenName: 'Jane',
        familyName: 'Doe',
        ehrId: '501',
      },
    }
    const invoiceQb = chainQb({
      getCount: vi.fn(async () => 1),
      getRawAndEntities: vi.fn(async () => ({
        entities: [invoice],
        raw: [{}],
      })),
    })

    const lineQb = chainQb({
      select: vi.fn(function select(this: unknown) {
        return this
      }),
      groupBy: vi.fn(function groupBy(this: unknown) {
        return this
      }),
      getRawMany: vi.fn(async () => []),
    })

    let repoCalls = 0
    const getRepository = vi.fn(() => {
      repoCalls += 1
      return repoCalls === 1
        ? { createQueryBuilder: () => invoiceQb }
        : { createQueryBuilder: () => lineQb }
    })

    const c = createCdrInvoiceController(deps(getRepository as never))
    const { res, body } = makeRes()
    await c.listInvoices(
      {
        principal: testPrincipal({ userId: 1, orgId: 10, canAccessPhi: false }),
        query: {},
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    const payload = body.current as {
      items: Array<{
        patient: { slug: string; displayFullName: string | null; ehrId: string | null }
      }>
    }
    expect(payload.items[0]?.patient.slug).toBe('pat1')
    expect(payload.items[0]?.patient.displayFullName).toBeNull()
    expect(payload.items[0]?.patient.ehrId).toBeNull()
  })

  it('getInvoice redacts descriptions and patient identity when canAccessPhi is false', async () => {
    const invoice = {
      id: '1',
      slug: 'inv1',
      ehrId: '9001',
      locationId: null,
      staffEhrUserId: null,
      sourceCaptureId: 'cap1',
      issuedAt: new Date('2026-05-11T00:00:00.000Z'),
      status: 'completed',
      totalAmountCents: '10000',
      currency: 'USD',
      clinicName: 'Springfield',
      staffName: 'Staff',
      paymentSource: null,
      paymentSourceName: null,
      managedCarePlan: null,
      insurancePolicy: null,
      patient: {
        slug: 'pat1',
        displayFullName: 'Jane Doe',
        givenName: 'Jane',
        familyName: 'Doe',
        ehrId: '501',
      },
    }
    const line = {
      slug: 'line1',
      ehrId: 'si-1',
      description: 'Secret hearing aid',
      cptCode: '92557',
      quantity: '1',
      unitAmountCents: '10000',
      totalAmountCents: '10000',
      lineTaxCents: '0',
      costCents: '0',
      lineAmountPaidCents: '0',
      lineAmountAdjustedCents: '0',
      lineAmountReturnedCents: '0',
      patientResponsibilityCents: '4000',
      insurerResponsibilityCents: '6000',
      billable: true,
      typeCode: null,
      subtypeCode: null,
      returnedAt: null,
      exchangedAt: null,
      deliveredAt: null,
      serialNumber: null,
      tier: null,
      referralSource: null,
      subReferralSource: null,
    }
    const getRepository = vi.fn((entity: { name: string }) => {
      switch (entity.name) {
        case 'CdrInvoice':
          return { findOne: vi.fn(async () => invoice) }
        case 'CdrLineItem':
          return { find: vi.fn(async () => [line]) }
        case 'CdrSourceCapture':
          return { findOneBy: vi.fn(async () => null) }
        case 'CdrAdjustment':
          return {
            find: vi.fn(async () => [
              {
                slug: 'adj1',
                ehrId: 'adj-1',
                adjustedAt: new Date('2026-05-12T00:00:00.000Z'),
                amountCents: '-500',
                adjustmentType: 'writeoff',
                description: 'Patient hardship note',
              },
            ]),
          }
        case 'CdrPayment':
          return {
            find: vi.fn(async () => [{ transactionType: 'refund', amountCents: '2000' }]),
          }
        default:
          return { findOneBy: vi.fn(async () => null), find: vi.fn(async () => []) }
      }
    })

    const c = createCdrInvoiceController(deps(getRepository as never))
    const { res, body } = makeRes()
    await c.getInvoice(
      {
        principal: testPrincipal({ userId: 1, orgId: 10, canAccessPhi: false }),
        params: { slug: 'inv1' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    const payload = body.current as {
      ehrId: string
      patient: { slug: string; displayFullName: string | null; ehrId: string | null }
      lineItems: Array<{
        ehrId: string | null
        description: string | null
        totalAmountCents: string | null
        patientResponsibilityCents: string | null
        insurerResponsibilityCents: string | null
        billable: boolean | null
      }>
      adjustments: Array<{ description: string | null; amountCents: string | null }>
      settlementCents: string
      rawPayloadAccess: string
    }
    expect(payload.ehrId).toBe('9001')
    expect(payload.patient.slug).toBe('pat1')
    expect(payload.patient.displayFullName).toBeNull()
    expect(payload.patient.ehrId).toBeNull()
    expect(payload.lineItems[0]?.ehrId).toBe('si-1')
    expect(payload.lineItems[0]?.description).toBeNull()
    expect(payload.lineItems[0]?.totalAmountCents).toBe('10000')
    expect(payload.lineItems[0]?.patientResponsibilityCents).toBe('4000')
    expect(payload.lineItems[0]?.insurerResponsibilityCents).toBe('6000')
    expect(payload.lineItems[0]?.billable).toBe(true)
    expect(payload.adjustments[0]?.description).toBeNull()
    expect(payload.adjustments[0]?.amountCents).toBe('-500')
    expect(payload.settlementCents).toBe('-2000')
    expect(payload.rawPayloadAccess).toBe('denied')
  })

  it('rejects an unlisted invoice sort column', async () => {
    const qb = chainQb({ getCount: vi.fn() })
    const c = createCdrInvoiceController(deps(() => ({ createQueryBuilder: () => qb }) as never))
    const { res, status } = makeRes()
    await c.listInvoices(
      {
        principal: testPrincipal({ userId: 1, orgId: 10 }),
        query: { sort: 'totalAmountCents' },
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(status.current).toBe(400)
    expect(qb.getCount).not.toHaveBeenCalled()
  })
})

describe('CDR payment offset list', () => {
  it('redacts patient identity when canAccessPhi is false', async () => {
    const payment = {
      slug: 'pay1',
      ehrId: 'ch1',
      paidAt: new Date('2026-05-11T00:00:00.000Z'),
      amountCents: '4900',
      transactionType: 'payment',
      paymentMethod: 'Cash',
      payerType: 'Patient',
      insurer: null,
      managedCarePlan: null,
      chargeId: null,
      clinicName: 'Springfield',
      staffName: 'Staff',
      saleTaxableTotalCents: null,
      saleNonTaxableTotalCents: null,
      saleTotalTaxCents: null,
      saleTotalCents: null,
      saleReturnsTotalCents: null,
      saleUnpaidTotalTaxRemainingCents: null,
      invoiceId: null,
      lineItemId: null,
      locationId: null,
      staffEhrUserId: null,
      sourceCaptureId: '1',
      patient: {
        slug: 'pat1',
        displayFullName: 'Jane Doe',
        givenName: 'Jane',
        familyName: 'Doe',
        ehrId: '501',
      },
    }
    const paymentQb = chainQb({
      getCount: vi.fn(async () => 1),
      getRawAndEntities: vi.fn(async () => ({
        entities: [payment],
        raw: [{}],
      })),
    })
    const c = createCdrPaymentController(
      deps(() => ({ createQueryBuilder: () => paymentQb }) as never),
    )
    const { res, body } = makeRes()
    await c.listPayments(
      {
        principal: testPrincipal({ userId: 1, orgId: 10, canAccessPhi: false }),
        query: {},
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    const payload = body.current as {
      items: Array<{
        patient: { slug: string; displayFullName: string | null; ehrId: string | null }
      }>
    }
    expect(payload.items[0]?.patient.slug).toBe('pat1')
    expect(payload.items[0]?.patient.displayFullName).toBeNull()
    expect(payload.items[0]?.patient.ehrId).toBeNull()
  })
})

describe('CDR line-item offset list', () => {
  it('redacts patient identity when canAccessPhi is false', async () => {
    const line = {
      slug: 'line1',
      description: 'Service A',
      cptCode: '92557',
      quantity: '1',
      unitAmountCents: '8500',
      totalAmountCents: '8500',
      lineTaxCents: '0',
      costCents: '5000',
      lineAmountPaidCents: '8500',
      lineAmountAdjustedCents: null,
      lineAmountReturnedCents: null,
      typeCode: null,
      subtypeCode: null,
      returnedAt: null,
      exchangedAt: null,
      deliveredAt: null,
      serialNumber: null,
      tier: null,
      referralSource: null,
      subReferralSource: null,
    }
    const lineQb = chainQb({
      getCount: vi.fn(async () => 1),
      getRawAndEntities: vi.fn(async () => ({
        entities: [line],
        raw: [
          {
            invoice_slug: 'inv1',
            invoice_ehrId: '9001',
            invoice_issuedAt: '2026-05-11T00:00:00.000Z',
            invoice_status: 'completed',
            invoice_clinicName: 'Springfield',
            invoice_staffName: 'Staff',
            patient_slug: 'pat1',
            patient_displayFullName: 'Jane Doe',
            patient_ehrId: '501',
          },
        ],
      })),
    })
    const c = createCdrInvoiceController(
      deps(() => ({ createQueryBuilder: () => lineQb }) as never),
    )
    const { res, body } = makeRes()
    await c.listLineItems(
      {
        principal: testPrincipal({ userId: 1, orgId: 10, canAccessPhi: false }),
        query: {},
        audit: undefined,
      } as unknown as Request,
      res,
      vi.fn(),
    )
    const payload = body.current as {
      items: Array<{
        patient: { slug: string; displayFullName: string | null; ehrId: string | null }
      }>
    }
    expect(payload.items[0]?.patient.slug).toBe('pat1')
    expect(payload.items[0]?.patient.displayFullName).toBeNull()
    expect(payload.items[0]?.patient.ehrId).toBeNull()
  })
})
